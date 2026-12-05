use data_encoding::BASE32;

use crate::vault::types::AccountInput;

/// Parse Google Authenticator `otpauth-migration://offline?data=...` URI.
/// Returns a list of AccountInput (one per OTP entry in the protobuf payload).
pub fn parse_migration_uri(uri: &str) -> Result<Vec<AccountInput>, String> {
    let uri = uri.trim();
    if !uri.starts_with("otpauth-migration://") {
        return Err("Not an otpauth-migration URI".into());
    }

    let uri_no_fragment = uri.split('#').next().unwrap_or(uri);
    let data_param = uri_no_fragment
        .split('?')
        .nth(1)
        .and_then(|q| {
            q.split('&').find_map(|kv| {
                let (k, v) = kv.split_once('=')?;
                if k == "data" {
                    Some(v)
                } else {
                    None
                }
            })
        })
        .ok_or("Missing 'data' parameter")?;

    // URL-decode then base64-decode
    let decoded_param =
        urlencoding::decode(data_param).map_err(|e| format!("URL decode error: {e}"))?;

    let payload = base64_decode(&decoded_param)?;
    parse_migration_payload(&payload)
}

fn base64_decode(input: &str) -> Result<Vec<u8>, String> {
    // Standard base64 with padding
    use data_encoding::BASE64;
    // Google sometimes omits padding, so add it
    let padded = match input.len() % 4 {
        2 => format!("{input}=="),
        3 => format!("{input}="),
        _ => input.to_string(),
    };
    BASE64
        .decode(padded.as_bytes())
        .map_err(|e| format!("Base64 decode error: {e}"))
}

/// Manual protobuf decoder for Google Authenticator MigrationPayload.
/// Field 1 (repeated, length-delimited) = OtpParameters messages.
fn parse_migration_payload(data: &[u8]) -> Result<Vec<AccountInput>, String> {
    let mut accounts = Vec::new();
    let mut pos = 0;

    while pos < data.len() {
        let (field_number, wire_type, new_pos) = read_tag(data, pos)?;
        pos = new_pos;

        if field_number == 1 && wire_type == 2 {
            // length-delimited: OtpParameters sub-message
            let (len, new_pos) = read_varint(data, pos)?;
            let end = new_pos
                .checked_add(len as usize)
                .ok_or("Invalid field length")?;
            if end > data.len() {
                return Err("Truncated protobuf".into());
            }
            pos = new_pos;
            if let Ok(input) = parse_otp_parameters(&data[pos..end]) {
                accounts.push(input);
            }
            pos = end;
        } else {
            pos = skip_field(data, pos, wire_type)?;
        }
    }

    if accounts.is_empty() {
        return Err("No valid OTP entries found in migration data".into());
    }

    Ok(accounts)
}

fn parse_otp_parameters(data: &[u8]) -> Result<AccountInput, String> {
    let mut secret_bytes: Option<Vec<u8>> = None;
    let mut name = String::new();
    let mut issuer = String::new();
    let mut algorithm_val: u64 = 0;
    let mut digits_val: u64 = 0;
    let mut otp_type: u64 = 0;

    let mut pos = 0;
    while pos < data.len() {
        let (field_number, wire_type, new_pos) = read_tag(data, pos)?;
        pos = new_pos;

        match (field_number, wire_type) {
            (1, 2) => {
                // secret (bytes, length-delimited)
                let (bytes, new_pos) = read_len_delimited(data, pos)?;
                secret_bytes = Some(bytes.to_vec());
                pos = new_pos;
            }
            (2, 2) => {
                // name (string)
                let (bytes, new_pos) = read_len_delimited(data, pos)?;
                name = String::from_utf8_lossy(bytes).to_string();
                pos = new_pos;
            }
            (3, 2) => {
                // issuer (string)
                let (bytes, new_pos) = read_len_delimited(data, pos)?;
                issuer = String::from_utf8_lossy(bytes).to_string();
                pos = new_pos;
            }
            (4, 0) => {
                // algorithm (varint enum)
                let (val, new_pos) = read_varint(data, pos)?;
                algorithm_val = val;
                pos = new_pos;
            }
            (5, 0) => {
                // digits (varint enum)
                let (val, new_pos) = read_varint(data, pos)?;
                digits_val = val;
                pos = new_pos;
            }
            (6, 0) => {
                // type (varint enum)
                let (val, new_pos) = read_varint(data, pos)?;
                otp_type = val;
                pos = new_pos;
            }
            _ => {
                pos = skip_field(data, pos, wire_type)?;
            }
        }
    }

    // Only TOTP (type=2) or unspecified (type=0, treat as TOTP)
    if otp_type == 1 {
        return Err("HOTP not supported".into());
    }

    let raw_secret = secret_bytes.ok_or("Missing secret")?;
    let secret = BASE32.encode(&raw_secret);

    // Parse issuer from name if not set (format: "issuer:account")
    let (parsed_issuer, account) = if let Some(idx) = name.find(':') {
        (
            name[..idx].trim().to_string(),
            name[idx + 1..].trim().to_string(),
        )
    } else {
        (String::new(), name.trim().to_string())
    };

    let final_issuer = if issuer.trim().is_empty() {
        parsed_issuer
    } else {
        issuer.trim().to_string()
    };

    let algorithm = match algorithm_val {
        2 => "SHA256",
        3 => "SHA512",
        // 4 = MD5: unsupported by totp-rs; reject rather than emit wrong codes
        4 => return Err("MD5 algorithm not supported".into()),
        _ => "SHA1",
    }
    .to_string();

    let digits = match digits_val {
        2 => 8,
        _ => 6, // 0=unspec and 1=SIX both default to 6
    };

    Ok(AccountInput {
        issuer: final_issuer,
        account,
        secret,
        algorithm,
        digits,
        period: 30,
    })
}

/// Read a length-delimited field's bytes, bounds-checked.
fn read_len_delimited(data: &[u8], pos: usize) -> Result<(&[u8], usize), String> {
    let (len, new_pos) = read_varint(data, pos)?;
    let end = new_pos
        .checked_add(len as usize)
        .ok_or("Invalid field length")?;
    if end > data.len() {
        return Err("Truncated field".into());
    }
    Ok((&data[new_pos..end], end))
}

/// Read a protobuf varint, return (value, new_position).
fn read_varint(data: &[u8], pos: usize) -> Result<(u64, usize), String> {
    let mut result: u64 = 0;
    let mut shift = 0;
    let mut i = pos;
    loop {
        if i >= data.len() {
            return Err("Unexpected end of varint".into());
        }
        let byte = data[i];
        result |= ((byte & 0x7F) as u64) << shift;
        i += 1;
        if byte & 0x80 == 0 {
            return Ok((result, i));
        }
        shift += 7;
        if shift >= 64 {
            return Err("Varint too long".into());
        }
    }
}

/// Read a protobuf tag, return (field_number, wire_type, new_position).
fn read_tag(data: &[u8], pos: usize) -> Result<(u64, u8, usize), String> {
    let (tag, new_pos) = read_varint(data, pos)?;
    let field_number = tag >> 3;
    let wire_type = (tag & 0x07) as u8;
    Ok((field_number, wire_type, new_pos))
}

/// Skip an unknown field, bounds-checked.
fn skip_field(data: &[u8], pos: usize, wire_type: u8) -> Result<usize, String> {
    match wire_type {
        0 => {
            // varint
            let (_, new_pos) = read_varint(data, pos)?;
            Ok(new_pos)
        }
        1 => {
            // 64-bit
            let end = pos.checked_add(8).ok_or("Invalid field length")?;
            if end > data.len() {
                return Err("Truncated field".into());
            }
            Ok(end)
        }
        2 => {
            // length-delimited
            let (len, new_pos) = read_varint(data, pos)?;
            let end = new_pos
                .checked_add(len as usize)
                .ok_or("Invalid field length")?;
            if end > data.len() {
                return Err("Truncated field".into());
            }
            Ok(end)
        }
        5 => {
            // 32-bit
            let end = pos.checked_add(4).ok_or("Invalid field length")?;
            if end > data.len() {
                return Err("Truncated field".into());
            }
            Ok(end)
        }
        _ => Err(format!("Unknown wire type {wire_type}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_invalid_scheme() {
        assert!(parse_migration_uri("otpauth://totp/foo").is_err());
    }

    #[test]
    fn test_missing_data_param() {
        assert!(parse_migration_uri("otpauth-migration://offline?foo=bar").is_err());
    }

    #[test]
    fn test_invalid_base64() {
        assert!(parse_migration_uri("otpauth-migration://offline?data=!!!invalid").is_err());
    }

    #[test]
    fn test_truncated_otp_parameters_no_panic() {
        // Outer: field 1, len 5 -> submessage [0x0A, 0x05, 'x', 'y', 'z']
        // Inner: field 1 (secret), len 5, but only 3 bytes remain -> must Err, not panic
        let payload = [0x0Au8, 0x05, 0x0A, 0x05, b'x', b'y', b'z'];
        assert!(parse_migration_payload(&payload).is_err());
    }

    #[test]
    fn test_skip_field_bounds_checked() {
        assert!(skip_field(&[0u8; 4], 0, 1).is_err());
        assert!(skip_field(&[0u8; 2], 0, 5).is_err());
        assert!(skip_field(&[10u8, 1, 2], 0, 2).is_err());
        assert_eq!(skip_field(&[0u8; 8], 0, 1).unwrap(), 8);
        assert_eq!(skip_field(&[0u8; 4], 0, 5).unwrap(), 4);
    }
}
