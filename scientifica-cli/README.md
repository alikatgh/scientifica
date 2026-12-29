# Scientifica CLI (`scientifica-cli`) — Linux, Windows & HPC Clusters

Clean-room Rust scientific CLI powered by our shared Apache-2.0 [`scientifica-core`](../crates/scientifica-core) engine — designed for Linux Slurm/HPC clusters, SSH servers, CI pipelines, Windows workstations, and macOS.

## Build & Test

```sh
cargo test -p scientifica-core -p scientifica-cli
cargo build -p scientifica-cli --release
./target/release/scientifica --help
```

## Example Commands

```sh
scientifica eval "532 nm to eV"
scientifica eval "MW CuSO4·5H2O"
scientifica eval "buffer PBS"
scientifica chem mw "CuSO4·5H2O"
scientifica units 532 nm eV
scientifica grim 3.45 18
scientifica stats welch "12.4,13.1,11.8,14.0" "10.2,9.8,11.1,10.5"
scientifica stats fdr "0.001,0.04,0.20,0.80"
scientifica stats meta "Chen2022:0.42:0.14,Patel2023:0.58:0.18,Lindqvist2024:0.25:0.12"
scientifica dna ATGGCCATTGTAATGGGCCGCTGAAAGGGTGCCCGATAG
scientifica bib check references.bib
scientifica pack inspect ./my-study.scientifica-pack
scientifica sha256 ./protocol.json
```
