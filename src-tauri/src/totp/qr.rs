//! Zero-dependency ISO/IEC 18004 QR Code encoder (Byte mode, Versions 1..=12, EC Level M).

const VERSION_SPECS: [(usize, usize, usize, usize, usize, usize); 12] = [
    // (total_data_cw, ec_per_block, g1_blocks, g1_data_cw, g2_blocks, g2_data_cw)
    (16, 10, 1, 16, 0, 0),   // V1 (21x21)  cap 14B
    (28, 16, 1, 28, 0, 0),   // V2 (25x25)  cap 26B
    (44, 26, 1, 44, 0, 0),   // V3 (29x29)  cap 42B
    (64, 18, 2, 32, 0, 0),   // V4 (33x33)  cap 62B
    (86, 24, 2, 43, 0, 0),   // V5 (37x37)  cap 84B
    (108, 16, 4, 27, 0, 0),  // V6 (41x41)  cap 106B
    (124, 18, 4, 31, 0, 0),  // V7 (45x45)  cap 122B
    (154, 22, 2, 38, 2, 39), // V8 (49x49)  cap 152B
    (182, 22, 3, 36, 2, 37), // V9 (53x53)  cap 180B
    (216, 26, 4, 43, 1, 44), // V10 (57x57) cap 213B
    (254, 30, 1, 50, 4, 51), // V11 (61x61) cap 251B
    (290, 22, 6, 36, 2, 37), // V12 (65x65) cap 287B
];

pub struct QrCode {
    pub size: usize,
    pub modules: Vec<bool>,
}

impl QrCode {
    /// Encode UTF-8 text using Byte mode at EC Level M (up to 287 bytes).
    pub fn encode_bytes(data: &[u8]) -> Result<Self, String> {
        let version = pick_version(data.len())?;
        let spec = VERSION_SPECS[version - 1];
        let size = version * 4 + 17;

        let data_cw = encode_data_codewords(data, version, spec.0);
        let codewords = build_interleaved_codewords(&data_cw, spec);

        let mut grid = QrGrid::new(size);
        grid.draw_function_patterns(version);
        grid.draw_codewords(&codewords);

        let mut best_mask = 0u8;
        let mut best_penalty = u32::MAX;
        for mask in 0..8u8 {
            grid.apply_mask(mask);
            grid.draw_format_bits(mask);
            let penalty = grid.penalty_score();
            if penalty < best_penalty {
                best_penalty = penalty;
                best_mask = mask;
            }
            grid.apply_mask(mask);
        }

        grid.apply_mask(best_mask);
        grid.draw_format_bits(best_mask);

        Ok(Self {
            size,
            modules: grid.modules,
        })
    }
}

fn pick_version(byte_len: usize) -> Result<usize, String> {
    for (idx, &(total_data_cw, ..)) in VERSION_SPECS.iter().enumerate() {
        let ver = idx + 1;
        let cci_bits = if ver >= 10 { 16 } else { 8 };
        let capacity_bytes = (total_data_cw * 8 - 4 - cci_bits) / 8;
        if byte_len <= capacity_bytes {
            return Ok(ver);
        }
    }
    Err("Account URI is too long for QR code".into())
}

fn push_bits(out: &mut Vec<u8>, bit_pos: &mut usize, val: u32, len: usize) {
    for i in (0..len).rev() {
        let bit = ((val >> i) & 1) as u8;
        let byte_idx = *bit_pos / 8;
        if byte_idx >= out.len() {
            out.push(0);
        }
        out[byte_idx] |= bit << (7 - (*bit_pos % 8));
        *bit_pos += 1;
    }
}

fn encode_data_codewords(data: &[u8], version: usize, total_data_cw: usize) -> Vec<u8> {
    let mut cw = Vec::with_capacity(total_data_cw);
    let mut bit_pos = 0usize;

    // Mode: Byte (0100), followed by 8- or 16-bit character count
    push_bits(&mut cw, &mut bit_pos, 0b0100, 4);
    let cci_bits = if version >= 10 { 16 } else { 8 };
    push_bits(&mut cw, &mut bit_pos, data.len() as u32, cci_bits);
    for &b in data {
        push_bits(&mut cw, &mut bit_pos, u32::from(b), 8);
    }

    // Up to 4 terminator zero bits, then pad to byte boundary
    let max_bits = total_data_cw * 8;
    let rem = (max_bits - bit_pos).min(4);
    push_bits(&mut cw, &mut bit_pos, 0, rem);
    let align = (8 - (bit_pos % 8)) % 8;
    push_bits(&mut cw, &mut bit_pos, 0, align);

    // Pad alternating 0xEC / 0x11
    let mut pad_ec = true;
    while cw.len() < total_data_cw {
        cw.push(if pad_ec { 0xEC } else { 0x11 });
        pad_ec = !pad_ec;
    }
    cw
}

fn gf_mul(mut x: u8, mut y: u8) -> u8 {
    let mut z = 0u8;
    for _ in 0..8 {
        if y & 1 != 0 {
            z ^= x;
        }
        let carry = x & 0x80 != 0;
        x <<= 1;
        if carry {
            x ^= 0x1D;
        }
        y >>= 1;
    }
    z
}

fn rs_generator(degree: usize) -> Vec<u8> {
    let mut gen = vec![0u8; degree];
    gen[degree - 1] = 1;
    let mut root = 1u8;
    for _ in 0..degree {
        for j in 0..degree {
            gen[j] = gf_mul(gen[j], root);
            if j + 1 < degree {
                gen[j] ^= gen[j + 1];
            }
        }
        root = gf_mul(root, 2);
    }
    gen
}

fn rs_remainder(data: &[u8], gen: &[u8]) -> Vec<u8> {
    let mut rem = vec![0u8; gen.len()];
    for &b in data {
        let factor = b ^ rem[0];
        rem.rotate_left(1);
        *rem.last_mut().expect("non-empty generator") = 0;
        for (r, &g) in rem.iter_mut().zip(gen.iter()) {
            *r ^= gf_mul(g, factor);
        }
    }
    rem
}

fn build_interleaved_codewords(
    data_cw: &[u8],
    (_, ec_len, g1_cnt, g1_len, g2_cnt, g2_len): (usize, usize, usize, usize, usize, usize),
) -> Vec<u8> {
    let gen = rs_generator(ec_len);
    let mut data_blocks = Vec::with_capacity(g1_cnt + g2_cnt);
    let mut ec_blocks = Vec::with_capacity(g1_cnt + g2_cnt);
    let mut offset = 0usize;

    for _ in 0..g1_cnt {
        let slice = &data_cw[offset..offset + g1_len];
        offset += g1_len;
        data_blocks.push(slice);
        ec_blocks.push(rs_remainder(slice, &gen));
    }
    for _ in 0..g2_cnt {
        let slice = &data_cw[offset..offset + g2_len];
        offset += g2_len;
        data_blocks.push(slice);
        ec_blocks.push(rs_remainder(slice, &gen));
    }

    let max_data_len = g1_len.max(g2_len);
    let mut result = Vec::with_capacity(data_cw.len() + (g1_cnt + g2_cnt) * ec_len);
    for i in 0..max_data_len {
        for blk in &data_blocks {
            if i < blk.len() {
                result.push(blk[i]);
            }
        }
    }
    for i in 0..ec_len {
        for ec in &ec_blocks {
            result.push(ec[i]);
        }
    }
    result
}

struct QrGrid {
    size: usize,
    modules: Vec<bool>,
    is_func: Vec<bool>,
}

impl QrGrid {
    fn new(size: usize) -> Self {
        Self {
            size,
            modules: vec![false; size * size],
            is_func: vec![false; size * size],
        }
    }

    fn get(&self, r: usize, c: usize) -> bool {
        self.modules[r * self.size + c]
    }

    fn set_func(&mut self, r: usize, c: usize, dark: bool) {
        let idx = r * self.size + c;
        self.modules[idx] = dark;
        self.is_func[idx] = true;
    }

    fn draw_finder(&mut self, r: usize, c: usize) {
        for dy in -1..=7isize {
            for dx in -1..=7isize {
                let rr = r as isize + dy;
                let cc = c as isize + dx;
                if rr >= 0 && rr < self.size as isize && cc >= 0 && cc < self.size as isize {
                    let dist = dy.abs_diff(3).max(dx.abs_diff(3));
                    let dark = dist != 2 && dist != 4;
                    self.set_func(rr as usize, cc as usize, dark);
                }
            }
        }
    }

    fn draw_alignment(&mut self, r: usize, c: usize) {
        for dy in -2..=2isize {
            for dx in -2..=2isize {
                let dist = dy.unsigned_abs().max(dx.unsigned_abs());
                self.set_func(
                    (r as isize + dy) as usize,
                    (c as isize + dx) as usize,
                    dist != 1,
                );
            }
        }
    }

    fn draw_function_patterns(&mut self, version: usize) {
        let s = self.size;
        // Timing patterns first (finders overwrite corners cleanly)
        for i in 0..s {
            self.set_func(6, i, i % 2 == 0);
            self.set_func(i, 6, i % 2 == 0);
        }

        // Three finder patterns + dark module
        self.draw_finder(0, 0);
        self.draw_finder(0, s - 7);
        self.draw_finder(s - 7, 0);
        self.set_func(s - 8, 8, true);

        // Alignment patterns (V2..=12)
        if version >= 2 {
            let pos: Vec<usize> = if version <= 6 {
                vec![6, s - 7]
            } else {
                vec![6, (s - 1) / 2, s - 7]
            };
            let last = pos.len() - 1;
            for (i, &r) in pos.iter().enumerate() {
                for (j, &c) in pos.iter().enumerate() {
                    if (i == 0 && j == 0) || (i == 0 && j == last) || (i == last && j == 0) {
                        continue;
                    }
                    self.draw_alignment(r, c);
                }
            }
        }

        // Reserve format info cells
        for i in 0..9 {
            if i != 6 {
                self.set_func(8, i, false);
                self.set_func(i, 8, false);
            }
        }
        for i in 0..8 {
            self.set_func(8, s - 8 + i, false);
            if i < 7 {
                self.set_func(s - 7 + i, 8, false);
            }
        }

        // Version info blocks (V7+)
        if version >= 7 {
            let mut rem = version as u32;
            for _ in 0..12 {
                rem = (rem << 1) ^ ((rem >> 11) * 0x1F25);
            }
            let bits = ((version as u32) << 12) | rem;
            for i in 0..18 {
                let bit = ((bits >> i) & 1) != 0;
                let a = s - 11 + (i % 3);
                let b = i / 3;
                self.set_func(a, b, bit);
                self.set_func(b, a, bit);
            }
        }
    }

    fn draw_codewords(&mut self, codewords: &[u8]) {
        let s = self.size;
        let total_bits = codewords.len() * 8;
        let mut bit_idx = 0usize;
        let mut right = (s - 1) as isize;

        while right >= 1 {
            if right == 6 {
                right = 5;
            }
            for vert in 0..s {
                for j in 0..2 {
                    let c = (right - j) as usize;
                    let upward = ((right + 1) & 2) == 0;
                    let r = if upward { s - 1 - vert } else { vert };
                    let idx = r * s + c;
                    if !self.is_func[idx] && bit_idx < total_bits {
                        let byte = codewords[bit_idx / 8];
                        let bit = ((byte >> (7 - (bit_idx % 8))) & 1) != 0;
                        self.modules[idx] = bit;
                        bit_idx += 1;
                    }
                }
            }
            right -= 2;
        }
    }

    fn apply_mask(&mut self, mask: u8) {
        let s = self.size;
        for r in 0..s {
            for c in 0..s {
                let idx = r * s + c;
                if self.is_func[idx] {
                    continue;
                }
                let invert = match mask {
                    0 => (r + c) % 2 == 0,
                    1 => r % 2 == 0,
                    2 => c % 3 == 0,
                    3 => (r + c) % 3 == 0,
                    4 => (r / 2 + c / 3) % 2 == 0,
                    5 => (r * c) % 2 + (r * c) % 3 == 0,
                    6 => ((r * c) % 2 + (r * c) % 3) % 2 == 0,
                    _ => ((r + c) % 2 + (r * c) % 3) % 2 == 0,
                };
                if invert {
                    self.modules[idx] = !self.modules[idx];
                }
            }
        }
    }

    fn draw_format_bits(&mut self, mask: u8) {
        // EC Level M indicator = 0b00
        let data = u32::from(mask);
        let mut rem = data;
        for _ in 0..10 {
            rem = (rem << 1) ^ ((rem >> 9) * 0x537);
        }
        let bits = ((data << 10) | rem) ^ 0x5412;

        let bit = |i: usize| ((bits >> (14 - i)) & 1) != 0;

        // First copy: around top-left finder (bits 14..0 from (8,0) around corner to (0,8))
        for i in 0..6 {
            self.set_func(8, i, bit(i));
        }
        self.set_func(8, 7, bit(6));
        self.set_func(8, 8, bit(7));
        self.set_func(7, 8, bit(8));
        for i in 9..15 {
            self.set_func(14 - i, 8, bit(i));
        }

        // Second copy: bottom-left (bits 14..8) & top-right (bits 7..0)
        let s = self.size;
        for i in 0..7 {
            self.set_func(s - 1 - i, 8, bit(i));
        }
        for i in 7..15 {
            self.set_func(8, s - 15 + i, bit(i));
        }
    }

    fn penalty_score(&self) -> u32 {
        let s = self.size;
        let mut score = 0u32;

        // N1: 5+ consecutive same-color modules in rows/cols
        for r in 0..s {
            score += line_run_penalty((0..s).map(|c| self.get(r, c)));
        }
        for c in 0..s {
            score += line_run_penalty((0..s).map(|r| self.get(r, c)));
        }

        // N2: 2x2 same-color blocks
        for r in 0..s - 1 {
            for c in 0..s - 1 {
                let v = self.get(r, c);
                if self.get(r, c + 1) == v && self.get(r + 1, c) == v && self.get(r + 1, c + 1) == v
                {
                    score += 3;
                }
            }
        }

        // N4: dark ratio deviation from 50%
        let dark = self.modules.iter().filter(|&&m| m).count();
        let pct = (dark * 100) / (s * s);
        let prev5 = (pct / 5) * 5;
        let next5 = prev5 + 5;
        let dev = prev5.abs_diff(50).min(next5.abs_diff(50)) / 5;
        score += (dev as u32) * 10;

        score
    }
}

fn line_run_penalty(iter: impl Iterator<Item = bool>) -> u32 {
    let mut score = 0u32;
    let mut run = 0u32;
    let mut prev: Option<bool> = None;
    for cur in iter {
        if prev == Some(cur) {
            run += 1;
        } else {
            if run >= 5 {
                score += 3 + (run - 5);
            }
            prev = Some(cur);
            run = 1;
        }
    }
    if run >= 5 {
        score += 3 + (run - 5);
    }
    score
}

#[cfg(test)]
mod tests {
    use super::*;

    fn decode_via_rqrr_and_quircs(qr: &QrCode) -> (String, String) {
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

        let img = image::GrayImage::from_raw(dim as u32, dim as u32, pixels).unwrap();

        let mut prepared = rqrr::PreparedImage::prepare(img.clone());
        let grids = prepared.detect_grids();
        let (_, rqrr_text) = grids[0].decode().expect("rqrr should decode QR");

        let mut decoder = quircs::Quirc::default();
        let quircs_text = decoder
            .identify(dim, dim, img.as_raw())
            .flatten()
            .find_map(|c| {
                c.decode()
                    .ok()
                    .map(|d| String::from_utf8_lossy(&d.payload).to_string())
            })
            .expect("quircs should decode QR");

        (rqrr_text, quircs_text)
    }

    #[test]
    fn roundtrips_short_medium_and_v7_plus_uris() {
        let cases = [
            // V2 (25x25)
            "otpauth://totp/Test:a@b.io?secret=JBSWY3DPEHPK3PXP",
            // V5 (37x37)
            "otpauth://totp/GitHub:octocat%40github.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=GitHub",
            // V7+ (version info bits tested)
            "otpauth://totp/Enterprise%20Portal:long.account.name%2Bproduction%40example-organization.io?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Enterprise%20Portal&algorithm=SHA256&digits=8&period=60",
            // V10+ (16-bit char count indicator tested)
            "otpauth://totp/Cloud%20Identity%20Provider:very.long.department.service.account%2Bstaging-cluster-01%40enterprise-security-domain.example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Cloud%20Identity%20Provider&algorithm=SHA512&digits=8&period=30",
        ];

        for uri in cases {
            let qr = QrCode::encode_bytes(uri.as_bytes()).expect("QR encode should succeed");
            let (rqrr_out, quircs_out) = decode_via_rqrr_and_quircs(&qr);
            assert_eq!(rqrr_out, uri);
            assert_eq!(quircs_out, uri);
        }
    }
}
