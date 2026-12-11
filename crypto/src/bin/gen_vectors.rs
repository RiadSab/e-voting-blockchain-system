//! Regenerate `vectors/vectors-v1.json` deterministically.
//!
//! Usage: `cargo run --features vectors --bin gen-vectors`
//!
//! The output is byte-identical across runs (fixed-seed ChaCha20). A diff in
//! the committed file is a protocol change — say why in the PR.

use std::fs;
use std::path::PathBuf;

use evote_crypto::vectors_format::{generate, to_canonical_string};

fn main() {
    let vectors = generate();
    let out = to_canonical_string(&vectors);

    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("vectors");
    fs::create_dir_all(&dir).expect("create vectors dir");
    let path = dir.join("vectors-v1.json");
    fs::write(&path, &out).expect("write vectors file");
    println!("wrote {} ({} bytes)", path.display(), out.len());
}
