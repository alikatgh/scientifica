# Scientifica CLI & Core (`scientifica-cli`) — Linux, Windows & HPC Clusters

**100% clean-room, zero-dependency pure Rust** scientific workbench designed for Linux (the primary OS of science, Slurm/HPC clusters, SSH servers, and CI pipelines), Windows, and macOS.

## Build Offline in ~1 Second (Zero External Crates)

```sh
cd scientifica-cli
cargo test
cargo build --release
./target/release/scientifica --help
```

## Example Commands

```sh
scientifica chem mw "CuSO4·5H2O"
scientifica units 532 nm eV
scientifica grim 3.45 18
scientifica stats welch "12.4,13.1,11.8,14.0" "10.2,9.8,11.1,10.5"
scientifica stats meta "Chen2022:0.42:0.14,Patel2023:0.58:0.18,Lindqvist2024:0.25:0.12"
scientifica dna ATGGCCATTGTAATGGGCCGCTGAAAGGGTGCCCGATAG
scientifica bib check references.bib
scientifica pack inspect ./my-study.scientifica-pack
```
