# fruitsim

`fruitsim` is a modular C++17 Monte Carlo photon-transport platform for fruit optics, with a Python
workflow for comparing SSC regression models. The bundled Golden Delicious configuration is
synthetic and is **not valid for real SSC prediction**.

## Interactive teaching studio

See the [Studio guide](apps/fruitsim_studio/README.md) for the offline teaching page, read-only Run viewer and controlled CPU ring experiment. In a source checkout, run these commands from the repository root with Node 22 and Python 3.11 or later.

```bash
cd apps/fruitsim_studio
npm ci
npm run build
npm test
python3 serve.py
```

Visit [the local experiment desk](http://127.0.0.1:8080/) or open `static/index.html` offline. The release archive includes the prebuilt page and example Runs. The physical simulation has no measured sugar labels. The separate ML lessons use a synthetic target.

## Repository map

Start with [`docs/architecture.md`](docs/architecture.md) for the directory responsibilities,
stable C++ interfaces, current geometry boundary, CLI/ML data flow and the parts that are still
planned rather than implemented. [`GUIDE.md`](docs/GUIDE.md) contains the full engineering guide and
[`docs/TECHNICAL_CHAIN.md`](docs/TECHNICAL_CHAIN.md) contains the file-level physical chain.

See the [P1 verification notes](docs/refactor/05-p1-verification.md) for the CPU/ML baseline,
the physical Run reader, and the unsupported backend combinations.

See the [Run recovery guide](docs/refactor/07-run-recovery.md) for Gateway restarts, event replay,
and the `repair-status` command.

## Build and test

The I/O library uses OpenSSL Crypto for SHA-256. Install its development headers
(`libssl-dev` on Debian/Ubuntu or `openssl-devel` on Fedora) before configuring.

```bash
cmake -S . -B build -DFRUITSIM_BUILD_TESTS=ON
cmake --build build --parallel
ctest --test-dir build --output-on-failure
```

The first configure downloads pinned nlohmann/json 3.12.0. CUDA and the GUI are off by default.

## Statistical apple shape

`fruitsim_shape` learns a mean radial surface and PCA deformation modes from the 100 aligned apple
point clouds in Zenodo record 15635995. It produces reproducible closed random meshes through the
Python and C++ `StatisticalFujiShape` implementations. The source record does not identify cultivar,
so the requested Fuji label remains explicitly unverified. See
[`docs/shape-model.md`](docs/shape-model.md) for download, training, sampling,
license and modelling limitations. The Monte Carlo kernel supports the analytic `LayeredSphere` on
CPU/CUDA and, via `configs/mesh_pencil_detector.json`, CPU reference transport on a sampled
statistical triangle mesh; the 3D GUI mesh viewport is still a subsequent stage.

## Run the apple simulation

```bash
./build/apps/fruitsim_cli/fruitsim_cli validate \
  --config configs/sphere_pencil.json

./build/apps/fruitsim_cli/fruitsim_cli run \
  --config configs/sphere_pencil.json \
  --output results/sphere_pencil
```

Outputs include `summary.csv`, radial `detectors.csv`, instrument `instrument.csv`, generic
`instrument_regions.csv`, `performance.csv`, optional `absorption_grid.csv`, `trajectories.csv` and
`manifest.json`. Use `--photons`, `--seed`, `--threads`
and `--backend` for controlled overrides. Omit `--seed` to use the configured value.
An explicit `--seed 0` selects zero. Use `validate --config FILE --backend cuda` to
check feature compatibility without querying a device. CUDA currently rejects
statistical meshes and detector-only trajectory sampling.

Each completed run writes `effective_config.json` with the applied overrides and material
properties. Mesh snapshots include both world-space surfaces. Check its SHA-256 against
`manifest.json`, then use the snapshot as the CLI input to replay the experiment.

```bash
./build/apps/fruitsim_cli/fruitsim_cli run --config results/sphere_pencil/effective_config.json --output results/replay
```

Both trajectory tables report final acceptance in `detector_accepted` and the state at the
recorded event in `detector_accepted_at_event`. Readers of older `detector_rays.csv` files
should use the new event column to reproduce the previous interpretation.

## Ring illumination and central sensor

The instrument demo uses a formal annular source, a two-layer flesh/skin sphere and a coaxial
circular detector with an aperture and acceptance cone:

```text
ring illumination -> layered skin/flesh transport -> surface escape
                  -> detector disk/acceptance filtering -> detected spectrum/path statistics
```

```bash
./build/apps/fruitsim_cli/fruitsim_cli run \
  --config configs/sphere_ring_detector.json \
  --output results/sphere_ring_detector --photons 20000 --backend cpu

./build/apps/fruitsim_cli/fruitsim_cli scan-ring \
  --config configs/sphere_ring_detector.json \
  --ring-radii 1,2,3,5,8,10,12,15 \
  --output results/ring_radius_scan --photons 10000 --backend cpu
```

`ring_scan.csv` is long-form in `(ring_radius_mm, wavelength_nm)` for direct `R(lambda, r)` analysis;
`ring_scan_manifest.json` records the seed, photon count, radii and demo assumptions.
`detection_efficiency = detected_weight / launched_photons`; detector collection observes escaped
weight and is never subtracted from R/T/A. Detected penetration/path statistics describe only light
accepted by this instrument geometry and are not interchangeable with all-photon penetration depth.
`detected_weight` is split into entry-surface `detected_specular_weight` and post-entry
`detected_diffuse_weight`. For layered spheres, penetration is the maximum geometric inward depth
`outer_radius - |point-center|`, maximized over every full path segment rather than only event
endpoints, and is not a projection on a photon-specific launch axis.
The CPU mesh path approximates radial depth at nine samples per segment, including both endpoints. Region path means
are detector-arrival-weighted, with generic per-region output plus skin/flesh compatibility columns.
All bundled instrument dimensions and optical properties are simulation assumptions, not calibrated
hardware data.

For reproducible CPU/CUDA throughput measurements, use `configs/bench_ring_detector.json` with
`--photons 20000`, `100000`, and `1000000`. Each result records wavelength count, total photons,
elapsed seconds and photons/s in `performance.csv` and `manifest.json`; no device runtime is assumed.

## Read spectra and replay workflows

See the [P4–P5 analysis guide](docs/refactor/06-python-analysis.md) for supported quantities,
experimental v2 input, label checks, and CARS replay compatibility. Both `visualize-run` and
`run-workflow` accept `--quantity` and `--tissue`. Physical runs can be plotted without labels.

## Generate data and compare SSC models

Use an environment containing NumPy, pandas, SciPy, scikit-learn and joblib:

```bash
PYTHONPATH=python python -m fruitsim_ml generate-demo \
  --output data/synthetic/synthetic_golden_delicious_v1.csv \
  --samples 600 --seed 20260819

PYTHONPATH=python python -m fruitsim_ml train \
  --config configs/ml_train.json
```

Training emits JSONL progress and writes a leaderboard, predictions, split assignments, metrics,
feature schema and serialized pipelines under `results/ml_train`.

## Optional components

```bash
cmake -S . -B build-gui -DFRUITSIM_BUILD_GUI=ON
cmake --build build-gui --parallel
./build-gui/apps/fruitsim_gui/fruitsim_gui

cmake -S . -B build-cuda \
  -DFRUITSIM_ENABLE_CUDA=ON
cmake --build build-cuda --parallel
ctest --test-dir build-cuda --output-on-failure
./build-cuda/apps/fruitsim_cli/fruitsim_cli run \
  --config configs/sphere_ring_detector.json \
  --output results/ring_sensor_cuda --photons 2000 --backend cuda
```

The GUI uses pinned Dear ImGui, ImPlot and GLFW sources. The CUDA scalar backend implements the same
layered-sphere photon lifecycle as the CPU reference, uses bounded batches, float propagation state,
double tallies and fixed-order host reduction. CUDA tests are skipped when no device is visible.

See [GUIDE.md](docs/GUIDE.md) for startup commands, architecture, assumptions and roadmap. See
[docs/TECHNICAL_CHAIN.md](docs/TECHNICAL_CHAIN.md) for the current end-to-end chain, source-file
mapping, implementation details and literature/reference boundaries.
