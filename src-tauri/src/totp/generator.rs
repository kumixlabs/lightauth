use std::time::{SystemTime, UNIX_EPOCH};

use crate::vault::types::Account;
use data_encoding::{BASE32, BASE32_NOPAD};
use totp_rs::{Algorithm, TOTP};

/// Strip all whitespace + uppercase. Every secret entering the vault must go through this.
pub fn sanitize_secret(secret: &str) -> String {
    secret.split_whitespace().collect::<String>().to_uppercase()
}

fn build_totp(
    secret: &str,
    algorithm: &str,
    digits: u8,
    period: u32,
    issuer: Option<String>,
    account: String,
) -> Result<TOTP, String> {
    if period == 0 {
        return Err("Period must be greater than 0".into());
    }
    if !(6..=8).contains(&digits) {
        return Err("Digits must be between 6 and 8".into());
    }

    let clean_secret = sanitize_secret(secret);
    if clean_secret.is_empty() {
        return Err("Secret cannot be empty".into());
    }
    let encoding = if clean_secret.contains('=') {
        BASE32
    } else {
        BASE32_NOPAD
    };
    let secret_bytes = encoding
        .decode(clean_secret.as_bytes())
        .map_err(|e| format!("Invalid Base32 secret: {e}"))?;
    if secret_bytes.is_empty() {
        return Err("Secret cannot be empty".into());
    }

    let algo = match algorithm.trim().to_uppercase().as_str() {
        "" | "SHA1" => Algorithm::SHA1,
        "SHA256" => Algorithm::SHA256,
        "SHA512" => Algorithm::SHA512,
        other => return Err(format!("Unsupported algorithm: {other}")),
    };

    // new_unchecked: totp-rs enforces RFC 6238's 128-bit minimum secret,
    // but many services (e.g. GitHub) issue 80-bit seeds. An authenticator
    // must accept whatever the service issued — HMAC handles any key length.
    Ok(TOTP::new_unchecked(
        algo,
        digits as usize,
        1,
        period as u64,
        secret_bytes,
        issuer,
        account,
    ))
}

pub fn build_otpauth_uri(account: &Account) -> Result<String, String> {
    let issuer = (!account.issuer.trim().is_empty()).then(|| account.issuer.clone());
    let totp = build_totp(
        &account.secret,
        &account.algorithm,
        account.digits,
        account.period,
        issuer,
        account.account.clone(),
    )?;
    Ok(totp.get_url())
}

pub fn generate_code(
    secret: &str,
    algorithm: &str,
    digits: u8,
    period: u32,
) -> Result<(String, u32), String> {
    let totp = build_totp(secret, algorithm, digits, period, None, String::new())?;

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| format!("System time error: {e}"))?
        .as_secs();

    let code = totp.generate(now);
    let seconds_remaining = period - (now % period as u64) as u32;

    Ok((code, seconds_remaining))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_generate_code_valid() {
        // RFC 6238 / RFC 4226 test vector: secret "12345678901234567890" in Base32 = GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
        let secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
        let res = generate_code(secret, "SHA1", 6, 30);
        assert!(res.is_ok());
        let (code, remaining) = res.unwrap();
        assert_eq!(code.len(), 6);
        assert!(remaining <= 30);
    }

    #[test]
    fn test_secret_whitespace_sanitization() {
        // Spaces within secret must not fail
        let dirty = "GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ";
        let res = generate_code(dirty, "SHA1", 6, 30);
        assert!(res.is_ok());
    }

    #[test]
    fn test_invalid_period() {
        let res = generate_code("JBSWY3DPEHPK3PXP", "SHA1", 6, 0);
        assert!(res.is_err());
    }

    #[test]
    fn test_short_secret_80bit() {
        // GitHub-style 10-byte (80-bit) seed — rejected by TOTP::new, must work here
        let res = generate_code("MFRGGZDFMZTWQ2LK", "SHA1", 6, 30);
        assert!(res.is_ok(), "80-bit secret must generate a code");
    }

    #[test]
    fn test_invalid_digits() {
        let res = generate_code("JBSWY3DPEHPK3PXP", "SHA1", 9, 30);
        assert!(res.is_err());
    }

    #[test]
    fn test_invalid_base32() {
        let res = generate_code("189!invalid", "SHA1", 6, 30);
        assert!(res.is_err());
    }

    #[test]
    fn test_unpadded_128bit_secret_succeeds() {
        // 16-byte ("1234567890123456") unpadded 26-char Base32 secret (common in otpauth:// URIs)
        let res = generate_code("GEZDGNBVGY3TQOJQGEZDGNBVGY", "SHA1", 6, 30);
        assert!(res.is_ok());
    }

    #[test]
    fn test_empty_secret_rejected() {
        assert!(generate_code("", "SHA1", 6, 30).is_err());
        assert!(generate_code("   ", "SHA1", 6, 30).is_err());
    }

    #[test]
    fn test_unsupported_algorithm_rejected() {
        assert!(generate_code("JBSWY3DPEHPK3PXP", "MD5", 6, 30).is_err());
        assert!(generate_code("JBSWY3DPEHPK3PXP", "SHA256", 8, 30).is_ok());
        assert!(generate_code("JBSWY3DPEHPK3PXP", "SHA512", 8, 30).is_ok());
    }

    #[test]
    fn test_build_otpauth_uri_encodes_fields() {
        let account = Account {
            id: "1".into(),
            workspace_id: "w1".into(),
            issuer: "GitHub".into(),
            account: "octocat".into(),
            secret: "JBSWY3DPEHPK3PXP".into(),
            algorithm: "SHA256".into(),
            digits: 8,
            period: 30,
            sort_order: 0,
            created_at: String::new(),
            updated_at: String::new(),
        };
        let uri = build_otpauth_uri(&account).unwrap();
        assert!(uri.starts_with("otpauth://totp/"));
        assert!(uri.contains("algorithm=SHA256"));
        assert!(uri.contains("digits=8"));
    }
}
