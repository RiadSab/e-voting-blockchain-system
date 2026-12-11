//! `tally-cli` — the ceremony and tally tool (docs/plan/04-cryptography.md §7).
//!
//! Runs OFFLINE by design: it consumes exported files, never RPC, so the
//! machine holding the election secret key needs no network (threat-model
//! invariant 4). Build: `cargo build --release --features cli`.
//!
//! ```text
//! tally-cli keygen   --out key.json [--pop]
//! tally-cli verify   --election election.json --ballots ballots.json [--aggregate aggregate.json]
//! tally-cli tally    --election election.json --ballots ballots.json --key key.json --out tally.json [--max-count N]
//! tally-cli bundle   --election election.json --ballots ballots.json --tally tally.json --out bundle.json
//! tally-cli calldata --tally tally.json
//! tally-cli simulate [--candidates 3] [--voters 10] [--seed 42]
//! ```

use std::error::Error;
use std::fs;
use std::path::PathBuf;
use std::process::ExitCode;

use ark_ec::Group as _;
use clap::{Parser, Subcommand};
use rand_chacha::rand_core::SeedableRng;
use rand_chacha::ChaCha20Rng;
use serde::{Deserialize, Serialize};
use sha2::{Digest as Sha2Digest, Sha256};

use evote_crypto::ballot::{build_ballot, verify_ballot};
use evote_crypto::ctx::ElectionContext;
use evote_crypto::curve::{scalar_from_hex, scalar_to_hex, G};
use evote_crypto::elgamal::{keygen, Ciphertext};
use evote_crypto::json::{
    BallotJson, BallotsFileJson, BranchJson, CiphertextJson, ElectionFileJson, PointJson,
    TallyResultJson,
};
use evote_crypto::schnorr::{prove_possession, verify_possession, SchnorrProof};
use evote_crypto::tally::{fold_ballots, tally, verify_election, TallyResult};
use evote_crypto::{Ballot, SPEC_ID};

#[derive(Parser)]
#[command(
    name = "tally-cli",
    version,
    about = "E-voting key ceremony & provable tally (offline)"
)]
struct Cli {
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// Generate an election keypair. WRITES THE SECRET KEY to --out; run on an
    /// offline machine and encrypt the file at rest (age/GPG) per the runbook.
    Keygen {
        #[arg(long)]
        out: PathBuf,
        /// Also emit a Schnorr proof-of-possession for the ceremony record.
        #[arg(long)]
        pop: bool,
    },
    /// Re-verify every ballot (and optionally the claimed/on-chain aggregate).
    Verify {
        #[arg(long)]
        election: PathBuf,
        #[arg(long)]
        ballots: PathBuf,
        #[arg(long)]
        aggregate: Option<PathBuf>,
    },
    /// Verify, fold, decrypt, and produce the provable tally file.
    Tally {
        #[arg(long)]
        election: PathBuf,
        #[arg(long)]
        ballots: PathBuf,
        /// Key file from `keygen` (holds the secret key).
        #[arg(long)]
        key: PathBuf,
        #[arg(long)]
        out: PathBuf,
        /// Discrete-log search bound; defaults to the number of ballots.
        #[arg(long)]
        max_count: Option<u64>,
    },
    /// Assemble the audit bundle (ballots + aggregate + tally) and print its sha256.
    Bundle {
        #[arg(long)]
        election: PathBuf,
        #[arg(long)]
        ballots: PathBuf,
        #[arg(long)]
        tally: PathBuf,
        #[arg(long)]
        out: PathBuf,
    },
    /// Print `publishTally` arguments from a tally file (for cast / manual submission).
    Calldata {
        #[arg(long)]
        tally: PathBuf,
    },
    /// Self-contained demo election: keygen → vote → tally → verify, no files needed.
    Simulate {
        #[arg(long, default_value_t = 3)]
        candidates: usize,
        #[arg(long, default_value_t = 10)]
        voters: usize,
        /// Seed for reproducible runs; omit for OS randomness.
        #[arg(long)]
        seed: Option<u64>,
    },
}

// ---------------------------------------------------------------------------
// File formats owned by the CLI
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct KeyFileJson {
    spec: String,
    /// SECRET. Anyone holding this value can decrypt every individual ballot.
    sk: String,
    pk: PointJson,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    proof_of_possession: Option<BranchLikePop>,
}

#[derive(Serialize, Deserialize)]
struct BranchLikePop {
    t: PointJson,
    c: String,
    z: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AggregateFileJson {
    aggregate: Vec<CiphertextJson>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TallyFileJson {
    spec: String,
    election: ElectionFileJson,
    ballot_count: usize,
    max_count: u64,
    aggregate: Vec<CiphertextJson>,
    tally: TallyResultJson,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BundleJson {
    version: u8,
    r#type: String,
    spec: String,
    election: ElectionFileJson,
    ballots: Vec<BallotJson>,
    aggregate: Vec<CiphertextJson>,
    tally: TallyResultJson,
}

// ---------------------------------------------------------------------------

type AnyError = Box<dyn Error>;

fn read_json<T: for<'de> Deserialize<'de>>(path: &PathBuf) -> Result<T, AnyError> {
    let raw = fs::read_to_string(path).map_err(|e| format!("read {}: {e}", path.display()))?;
    Ok(serde_json::from_str(&raw).map_err(|e| format!("parse {}: {e}", path.display()))?)
}

fn write_json<T: Serialize>(path: &PathBuf, value: &T) -> Result<Vec<u8>, AnyError> {
    let mut s = serde_json::to_string_pretty(value)?;
    s.push('\n');
    fs::write(path, &s).map_err(|e| format!("write {}: {e}", path.display()))?;
    Ok(s.into_bytes())
}

fn load_election(
    path: &PathBuf,
) -> Result<(ElectionFileJson, ElectionContext, G, usize), AnyError> {
    let file: ElectionFileJson = read_json(path)?;
    let ctx = file.context()?;
    let pk = file.public_key()?;
    let n = file.num_candidates;
    Ok((file, ctx, pk, n))
}

fn load_ballots(path: &PathBuf) -> Result<Vec<Ballot>, AnyError> {
    let file: BallotsFileJson = read_json(path)?;
    Ok(file.into_ballots()?)
}

fn cmd_keygen(out: PathBuf, pop: bool) -> Result<(), AnyError> {
    let mut rng = rand::rngs::OsRng;
    let kp = keygen(&mut rng);
    let pop_json = pop.then(|| {
        let p: SchnorrProof = prove_possession(&kp.sk, &kp.pk, &mut rng);
        debug_assert!(verify_possession(&kp.pk, &p));
        BranchLikePop {
            t: PointJson::from_point(&p.t),
            c: scalar_to_hex(&p.c),
            z: scalar_to_hex(&p.z),
        }
    });
    let file = KeyFileJson {
        spec: SPEC_ID.into(),
        sk: scalar_to_hex(&kp.sk),
        pk: PointJson::from_point(&kp.pk),
        proof_of_possession: pop_json,
    };
    write_json(&out, &file)?;
    let pk = PointJson::from_point(&kp.pk);
    println!("public key (put into election metadata / createElection):");
    println!("  x: {}", pk.x);
    println!("  y: {}", pk.y);
    eprintln!();
    eprintln!("⚠ {} contains the ELECTION SECRET KEY.", out.display());
    eprintln!("⚠ Keep this machine offline; encrypt the file at rest (age/GPG); never copy it to a networked host.");
    Ok(())
}

fn cmd_verify(
    election: PathBuf,
    ballots: PathBuf,
    aggregate: Option<PathBuf>,
) -> Result<(), AnyError> {
    let (_, ctx, pk, n) = load_election(&election)?;
    let ballots = load_ballots(&ballots)?;
    let mut ok = 0usize;
    let mut failed = Vec::new();
    for (i, b) in ballots.iter().enumerate() {
        match verify_ballot(&ctx, n, b, &pk) {
            Ok(()) => ok += 1,
            Err(e) => failed.push((i, e)),
        }
    }
    println!("ballots: {} verified, {} failed", ok, failed.len());
    for (i, e) in &failed {
        println!("  ballot {i}: {e}");
    }
    if let Some(path) = aggregate {
        let agg_file: AggregateFileJson = read_json(&path)?;
        let claimed: Vec<Ciphertext> = agg_file
            .aggregate
            .iter()
            .map(|c| c.to_ciphertext())
            .collect::<Result<_, _>>()?;
        let fold = fold_ballots(&ballots, n)?;
        if fold == claimed {
            println!("aggregate: matches the recomputed fold ✓");
        } else {
            return Err("aggregate MISMATCH against recomputed fold".into());
        }
    }
    if failed.is_empty() {
        println!("ALL CHECKS PASSED");
        Ok(())
    } else {
        Err(format!("{} ballot(s) failed verification", failed.len()).into())
    }
}

fn cmd_tally(
    election: PathBuf,
    ballots_path: PathBuf,
    key: PathBuf,
    out: PathBuf,
    max_count: Option<u64>,
) -> Result<(), AnyError> {
    let (efile, ctx, pk, n) = load_election(&election)?;
    let key_file: KeyFileJson = read_json(&key)?;
    let sk = scalar_from_hex(&key_file.sk)?;
    if G::generator() * sk != pk {
        return Err("key file does not match the election public key".into());
    }

    let ballots = load_ballots(&ballots_path)?;
    // Defense in depth: never tally an unverified ballot, even though the
    // chain already rejected invalid ones.
    for (i, b) in ballots.iter().enumerate() {
        verify_ballot(&ctx, n, b, &pk).map_err(|e| format!("ballot {i} invalid: {e}"))?;
    }
    let aggregate = fold_ballots(&ballots, n)?;
    let bound = max_count.unwrap_or(ballots.len() as u64);
    let mut rng = rand::rngs::OsRng;
    let result: TallyResult = tally(&ctx, &sk, &aggregate, bound, &mut rng)?;

    // Self-check before writing anything.
    verify_election(&ctx, &pk, n, &ballots, Some(&aggregate), &result)?;

    let file = TallyFileJson {
        spec: SPEC_ID.into(),
        election: efile,
        ballot_count: ballots.len(),
        max_count: bound,
        aggregate: aggregate
            .iter()
            .map(CiphertextJson::from_ciphertext)
            .collect(),
        tally: TallyResultJson::from_result(&result),
    };
    write_json(&out, &file)?;
    println!("counts: {:?}", result.counts);
    println!("wrote {} (self-verified)", out.display());
    Ok(())
}

fn cmd_bundle(
    election: PathBuf,
    ballots: PathBuf,
    tally_path: PathBuf,
    out: PathBuf,
) -> Result<(), AnyError> {
    let (efile, ctx, pk, n) = load_election(&election)?;
    let ballots = load_ballots(&ballots)?;
    let tfile: TallyFileJson = read_json(&tally_path)?;
    let aggregate: Vec<Ciphertext> = tfile
        .aggregate
        .iter()
        .map(|c| c.to_ciphertext())
        .collect::<Result<_, _>>()?;
    let result = tfile.tally.to_result()?;

    // A bundle must never be published unverified.
    verify_election(&ctx, &pk, n, &ballots, Some(&aggregate), &result)?;

    let bundle = BundleJson {
        version: 1,
        r#type: "evote-audit-bundle".into(),
        spec: SPEC_ID.into(),
        election: efile,
        ballots: ballots.iter().map(BallotJson::from_ballot).collect(),
        aggregate: tfile.aggregate,
        tally: tfile.tally,
    };
    let bytes = write_json(&out, &bundle)?;
    let hash = Sha256::digest(&bytes);
    println!("wrote {}", out.display());
    println!("sha256(bundle) = 0x{}", hex::encode(hash));
    println!("→ upload the file to IPFS; pass the CID and this hash to publishTally.");
    Ok(())
}

fn cmd_calldata(tally_path: PathBuf) -> Result<(), AnyError> {
    let tfile: TallyFileJson = read_json(&tally_path)?;
    let counts_dec: Vec<String> = tfile.tally.counts.iter().map(|c| c.to_string()).collect();
    let shares: Vec<[String; 2]> = tfile
        .tally
        .shares
        .iter()
        .map(|s| [s.x.clone(), s.y.clone()])
        .collect();
    let proofs: Vec<[String; 6]> = tfile
        .tally
        .proofs
        .iter()
        .map(|p: &BranchJson| {
            [
                p.a1x.clone(),
                p.a1y.clone(),
                p.a2x.clone(),
                p.a2y.clone(),
                p.c.clone(),
                p.z.clone(),
            ]
        })
        .collect();
    let out = serde_json::json!({
        "function": "publishTally(uint256[] tallies, uint256[2][] shares, (uint256,uint256,uint256,uint256,uint256,uint256)[] decProofs, string bundleCid, bytes32 bundleHash)",
        "tallies": counts_dec,
        "shares": shares,
        "decProofs": proofs,
        "note": "bundleCid/bundleHash come from `tally-cli bundle` + your IPFS add"
    });
    println!("{}", serde_json::to_string_pretty(&out)?);
    Ok(())
}

fn cmd_simulate(candidates: usize, voters: usize, seed: Option<u64>) -> Result<(), AnyError> {
    let ctx = ElectionContext::new(31337, [0xEE; 20], 1);
    println!("── simulated election ── candidates: {candidates}, voters: {voters}");
    println!(
        "context: chainId=31337 electionAddress={} electionId=1",
        ctx.address_hex()
    );

    let run = |rng: &mut dyn DynRng| -> Result<(), AnyError> {
        let kp = keygen(&mut RngAdapter(&mut *rng));
        let mut choices = Vec::with_capacity(voters);
        let mut ballots = Vec::with_capacity(voters);
        for v in 0..voters {
            let choice = (rng.next_u64() as usize) % candidates;
            let b = build_ballot(&ctx, choice, candidates, &kp.pk, &mut RngAdapter(&mut *rng))?;
            verify_ballot(&ctx, candidates, &b, &kp.pk)?;
            choices.push(choice);
            ballots.push(b);
            println!("voter {v:>3} cast an encrypted ballot (choice hidden on the wire)");
        }
        let aggregate = fold_ballots(&ballots, candidates)?;
        let result = tally(
            &ctx,
            &kp.sk,
            &aggregate,
            voters as u64,
            &mut RngAdapter(&mut *rng),
        )?;
        verify_election(
            &ctx,
            &kp.pk,
            candidates,
            &ballots,
            Some(&aggregate),
            &result,
        )?;

        let mut expected = vec![0u64; candidates];
        for c in &choices {
            expected[*c] += 1;
        }
        println!("tally (proven):  {:?}", result.counts);
        println!("plaintext truth: {expected:?}");
        assert_eq!(result.counts, expected);
        println!("universal verification: ALL CHECKS PASSED ✓");
        Ok(())
    };

    match seed {
        Some(s) => {
            let mut rng = ChaCha20Rng::seed_from_u64(s);
            run(&mut rng)
        }
        None => {
            let mut rng = rand::rngs::OsRng;
            run(&mut rng)
        }
    }
}

/// Object-safe RNG plumbing so `simulate` can take either OsRng or a seeded rng.
trait DynRng {
    fn next_u64(&mut self) -> u64;
    fn fill(&mut self, dest: &mut [u8]);
}
impl<R: rand::RngCore + rand::CryptoRng> DynRng for R {
    fn next_u64(&mut self) -> u64 {
        rand::RngCore::next_u64(self)
    }
    fn fill(&mut self, dest: &mut [u8]) {
        rand::RngCore::fill_bytes(self, dest)
    }
}
struct RngAdapter<'a>(&'a mut dyn DynRng);
impl rand::RngCore for RngAdapter<'_> {
    fn next_u32(&mut self) -> u32 {
        self.0.next_u64() as u32
    }
    fn next_u64(&mut self) -> u64 {
        self.0.next_u64()
    }
    fn fill_bytes(&mut self, dest: &mut [u8]) {
        self.0.fill(dest)
    }
    fn try_fill_bytes(&mut self, dest: &mut [u8]) -> Result<(), rand::Error> {
        self.0.fill(dest);
        Ok(())
    }
}
impl rand::CryptoRng for RngAdapter<'_> {}

fn main() -> ExitCode {
    let cli = Cli::parse();
    let result = match cli.cmd {
        Cmd::Keygen { out, pop } => cmd_keygen(out, pop),
        Cmd::Verify {
            election,
            ballots,
            aggregate,
        } => cmd_verify(election, ballots, aggregate),
        Cmd::Tally {
            election,
            ballots,
            key,
            out,
            max_count,
        } => cmd_tally(election, ballots, key, out, max_count),
        Cmd::Bundle {
            election,
            ballots,
            tally,
            out,
        } => cmd_bundle(election, ballots, tally, out),
        Cmd::Calldata { tally } => cmd_calldata(tally),
        Cmd::Simulate {
            candidates,
            voters,
            seed,
        } => cmd_simulate(candidates, voters, seed),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("error: {e}");
            ExitCode::FAILURE
        }
    }
}
