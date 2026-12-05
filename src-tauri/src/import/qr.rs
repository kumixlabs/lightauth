use std::path::Path;

use image::{DynamicImage, GrayImage};

use crate::import::migration::parse_migration_uri;
use crate::import::uri::parse_otpauth_uri;
use crate::vault::types::AccountInput;

/// Decode a QR code image file.
/// Supports both standard `otpauth://totp/...` (single account)
/// and Google Authenticator `otpauth-migration://offline?data=...` (multiple accounts).
pub fn decode_qr_image(path: &Path) -> Result<Vec<AccountInput>, String> {
    let img = image::open(path).map_err(|e| format!("Failed to open image: {e}"))?;
    decode_qr_dynamic_image(&img)
}

/// Decode a QR code directly from raw in-memory image bytes (clipboard paste, etc.).
pub fn decode_qr_bytes(bytes: &[u8]) -> Result<Vec<AccountInput>, String> {
    let img =
        image::load_from_memory(bytes).map_err(|e| format!("Failed to decode image bytes: {e}"))?;
    decode_qr_dynamic_image(&img)
}

/// Uses sequential image preprocessing to handle low-quality photos:
/// 1. Raw grayscale (rqrr)
/// 2. 2× nearest-neighbor upscale (rqrr)
/// 3. 3× Lanczos upscale (rqrr)
/// 4. quircs on raw + 2× — handles perspective distortion in phone photos
fn decode_qr_dynamic_image(img: &DynamicImage) -> Result<Vec<AccountInput>, String> {
    let luma = img.to_luma8();
    if let Some(content) = try_decode_qr(&luma) {
        return parse_qr_content(&content);
    }

    let (w, h) = (img.width(), img.height());
    let upscale_2x = img
        .resize_exact(w * 2, h * 2, image::imageops::FilterType::Nearest)
        .to_luma8();
    if let Some(content) = try_decode_qr(&upscale_2x) {
        return parse_qr_content(&content);
    }

    if (w as u64).saturating_mul(h as u64) <= 4_000_000 {
        let upscale_3x = img
            .resize(w * 3, h * 3, image::imageops::FilterType::Lanczos3)
            .to_luma8();
        if let Some(content) = try_decode_qr(&upscale_3x) {
            return parse_qr_content(&content);
        }
    }

    // Last resort: quircs does per-grid perspective correction, which rescues
    // angled/blurry phone photos that rqrr cannot detect at all.
    if let Some(content) = quircs_decode(&luma).or_else(|| quircs_decode(&upscale_2x)) {
        return parse_qr_content(&content);
    }

    Err("Could not decode QR code from image. Try a clearer photo with good lighting.".into())
}

fn try_decode_qr(luma: &GrayImage) -> Option<String> {
    let mut prepared = rqrr::PreparedImage::prepare(luma.clone());
    let grids = prepared.detect_grids();
    grids
        .into_iter()
        .find_map(|grid| grid.decode().ok().map(|(_, content)| content))
}

/// Decode via quircs (perspective-correcting decoder).
fn quircs_decode(luma: &GrayImage) -> Option<String> {
    let mut decoder = quircs::Quirc::default();
    let codes = decoder.identify(luma.width() as usize, luma.height() as usize, luma.as_raw());
    codes.flatten().find_map(|code| {
        code.decode()
            .ok()
            .map(|d| String::from_utf8_lossy(&d.payload).to_string())
    })
}

fn parse_qr_content(content: &str) -> Result<Vec<AccountInput>, String> {
    let content = content.trim();
    if content.starts_with("otpauth-migration://") {
        parse_migration_uri(content)
    } else {
        parse_otpauth_uri(content).map(|a| vec![a])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::totp::qr::QrCode;
    use std::io::Cursor;

    #[test]
    fn decodes_qr_from_in_memory_png_bytes() {
        let uri = "otpauth://totp/GitHub:octocat?secret=JBSWY3DPEHPK3PXP&issuer=GitHub";
        let qr = QrCode::encode_bytes(uri.as_bytes()).unwrap();
        let scale = 4usize;
        let quiet = 4usize;
        let dim = (qr.size + quiet * 2) * scale;
        let mut pixels = vec![255u8; dim * dim];
        for r in 0..qr.size {
            for c in 0..qr.size {
                if qr.modules[r * qr.size + c] {
                    let y0 = (r + quiet) * scale;
                    let x0 = (c + quiet) * scale;
                    for dy in 0..scale {
                        for dx in 0..scale {
                            pixels[(y0 + dy) * dim + (x0 + dx)] = 0;
                        }
                    }
                }
            }
        }
        let img = image::DynamicImage::ImageLuma8(
            GrayImage::from_raw(dim as u32, dim as u32, pixels).unwrap(),
        );
        let mut buf = Vec::new();
        img.write_to(&mut Cursor::new(&mut buf), image::ImageFormat::Png)
            .unwrap();

        let parsed = decode_qr_bytes(&buf).unwrap();
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].issuer, "GitHub");
        assert_eq!(parsed[0].account, "octocat");
        assert_eq!(parsed[0].secret, "JBSWY3DPEHPK3PXP");
    }
}
