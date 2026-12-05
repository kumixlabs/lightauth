use url::Url;

use crate::totp::generator::generate_code;
use crate::vault::types::AccountInput;

/// Parse an `otpauth://totp/...` URI into an AccountInput.
pub fn parse_otpauth_uri(uri: &str) -> Result<AccountInput, String> {
    let url = Url::parse(uri.trim()).map_err(|e| format!("Invalid URI: {e}"))?;

    if url.scheme() != "otpauth" {
        return Err("URI must start with otpauth://".into());
    }
    if url.host_str() != Some("totp") {
        return Err("Only TOTP URIs are supported".into());
    }

    // Decode the whole label first: exporters (Google Authenticator, Aegis,
    // 2FAS) percent-encode the `Issuer:account` separator as %3A.
    let label = urlencoding::decode(url.path().trim_start_matches('/'))
        .map_err(|e| format!("Invalid UTF-8 in label: {e}"))?
        .into_owned();
    let (issuer_from_label, account_name) = match label.find(':') {
        Some(idx) => (
            label[..idx].trim().to_string(),
            label[idx + 1..].trim().to_string(),
        ),
        None => (String::new(), label.trim().to_string()),
    };

    let params: std::collections::HashMap<_, _> = url.query_pairs().collect();

    let secret = params
        .get("secret")
        .ok_or("Missing 'secret' parameter")?
        .to_string();

    let issuer = params
        .get("issuer")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(issuer_from_label);

    let algorithm = params
        .get("algorithm")
        .map(|s| s.trim().to_uppercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "SHA1".into());

    let digits = match params.get("digits") {
        Some(s) if !s.trim().is_empty() => s
            .trim()
            .parse::<u8>()
            .map_err(|_| format!("Invalid digits parameter: {s}"))?,
        _ => 6,
    };

    let period = match params.get("period") {
        Some(s) if !s.trim().is_empty() => s
            .trim()
            .parse::<u32>()
            .map_err(|_| format!("Invalid period parameter: {s}"))?,
        _ => 30,
    };

    // Validate secret/algorithm/digits/period eagerly so malformed single URIs fail clearly.
    generate_code(&secret, &algorithm, digits, period)?;

    Ok(AccountInput {
        issuer,
        account: account_name,
        secret,
        algorithm,
        digits,
        period,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_standard_uri() {
        let uri = "otpauth://totp/GitHub:octocat?secret=JBSWY3DPEHPK3PXP&issuer=GitHub&algorithm=SHA1&digits=6&period=30";
        let res = parse_otpauth_uri(uri).unwrap();
        assert_eq!(res.issuer, "GitHub");
        assert_eq!(res.account, "octocat");
        assert_eq!(res.secret, "JBSWY3DPEHPK3PXP");
        assert_eq!(res.algorithm, "SHA1");
        assert_eq!(res.digits, 6);
        assert_eq!(res.period, 30);
    }

    #[test]
    fn test_parse_uri_issuer_from_label() {
        let uri = "otpauth://totp/Google:user@gmail.com?secret=JBSWY3DPEHPK3PXP";
        let res = parse_otpauth_uri(uri).unwrap();
        assert_eq!(res.issuer, "Google");
        assert_eq!(res.account, "user@gmail.com");
        assert_eq!(res.digits, 6);
        assert_eq!(res.period, 30);
    }

    #[test]
    fn test_parse_uri_encoded_separator() {
        // Real-world export form: separator percent-encoded, account with + and %
        let uri = "otpauth://totp/ACME%20Corp%3Ajohn%2Btest%40acme.io?secret=JBSWY3DPEHPK3PXP";
        let res = parse_otpauth_uri(uri).unwrap();
        assert_eq!(res.issuer, "ACME Corp");
        assert_eq!(res.account, "john+test@acme.io");
    }

    #[test]
    fn test_parse_uri_missing_secret() {
        let uri = "otpauth://totp/Test:user";
        assert!(parse_otpauth_uri(uri).is_err());
    }

    #[test]
    fn test_parse_uri_invalid_scheme() {
        let uri = "https://example.com/totp?secret=JBSWY3DPEHPK3PXP";
        assert!(parse_otpauth_uri(uri).is_err());
    }

    #[test]
    fn test_parse_uri_keeps_label_issuer_when_query_issuer_empty() {
        let uri = "otpauth://totp/GitHub:%20octocat?secret=JBSWY3DPEHPK3PXP&issuer=";
        let res = parse_otpauth_uri(uri).unwrap();
        assert_eq!(res.issuer, "GitHub");
        assert_eq!(res.account, "octocat");
    }

    #[test]
    fn test_parse_uri_rejects_invalid_params_and_secret() {
        assert!(
            parse_otpauth_uri("otpauth://totp/Test:user?secret=JBSWY3DPEHPK3PXP&digits=abc")
                .is_err()
        );
        assert!(
            parse_otpauth_uri("otpauth://totp/Test:user?secret=JBSWY3DPEHPK3PXP&period=abc")
                .is_err()
        );
        assert!(parse_otpauth_uri(
            "otpauth://totp/Test:user?secret=JBSWY3DPEHPK3PXP&algorithm=MD5"
        )
        .is_err());
        assert!(parse_otpauth_uri("otpauth://totp/Test:user?secret=INVALID!").is_err());
        assert!(parse_otpauth_uri("otpauth://totp/Test:user?secret=").is_err());
    }
}
