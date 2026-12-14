# Fruitsim · Interactive machine learning and fruit optics

[**Open the lab**](https://rubbishbro.github.io/Optical-Fruit-Simulation/) · [**Try the model challenge**](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/compare) · [Offline downloads](https://github.com/rubbishbro/Optical-Fruit-Simulation/releases/latest) · [简体中文](README.md)

[![CI](https://github.com/rubbishbro/Optical-Fruit-Simulation/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rubbishbro/Optical-Fruit-Simulation/actions/workflows/ci.yml)
[![Live demo](https://github.com/rubbishbro/Optical-Fruit-Simulation/actions/workflows/pages.yml/badge.svg?branch=main)](https://rubbishbro.github.io/Optical-Fruit-Simulation/)
[![Release](https://img.shields.io/github/v/release/rubbishbro/Optical-Fruit-Simulation?color=08775d)](https://github.com/rubbishbro/Optical-Fruit-Simulation/releases/latest)
[![MIT](https://img.shields.io/badge/license-MIT-526972)](LICENSE)

Why does a detector count 60 photons yet report only 0.11127% reflectance? Does smoothing a spectrum improve predictions for every batch? Fruitsim lets students pause a calculation, substitute a sample’s values into the formula and test their reasoning against recorded results.

[![A 17-second tour of the instrument, photon paths, SNV, CARS, PCA and cross-validation. Click to open Fruitsim.](docs/images/classroom.gif)](https://rubbishbro.github.io/Optical-Fruit-Simulation/)

**The interface is in Simplified Chinese.** The links below open individual lessons. Use ▶ to play, the timeline to scrub, and 公式推导 to inspect a derivation. Share the address of any lesson to give students a fresh start without sharing your position or model choice.

## Three classroom experiments

1. [Trace a detected photon](https://rubbishbro.github.io/Optical-Fruit-Simulation/#photon). Select 5 mm, 500 nm and photon #114. At event 15 it enters the flesh. Click 同步查看二维投影 to see the same event in 2D. Of 20,000 launched packets, 60 reach the detector. Their combined weight is about 22.255. Divide that weight by 20,000 to recover the displayed reflectance.
2. [Inspect wavelength selection](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/cars). Step through six CARS rounds. At each round, compare the retained wavelengths with the cross-validation error. Ask which subset students would choose before showing the final selection.
3. [Choose a model before seeing its holdout score](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/compare). Pick SG and click 逐折. Smoothing lowers the average error but only improves two of the four batches. Click 锁定流程并揭示 to reveal the selected pipeline’s holdout performance. This is a classroom exercise. The downloaded file contains the answers.

## All 13 lessons

| Stage | Interactive lessons |
| --- | --- |
| Measurement | [Where the sensor signal comes from](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/signal) |
| Data preparation | [Spectra and batch splits](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/raw) |
| Preprocessing | [Column scaling](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/standard) · [Savitzky–Golay](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/sg) · [Standard normal variate](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/snv) |
| Features | [Principal component analysis](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/pca) · [CARS wavelength selection](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/cars) |
| Regression | [Partial least squares](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/pls) · [Multiple linear regression](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/mlr) · [Support vector regression](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/svr) · [Random forest](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/rf) |
| Evaluation | [Compare eight pipelines](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/compare) · [Prediction errors and holdout evaluation](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab/metrics) |

![A PCA lesson showing a wavelength probe, a loading curve and the values used in the calculation](docs/images/pca.png)

## What the data represent

The Blender model illustrates the apparatus. The C++ Monte Carlo simulation uses a two-layer sphere with synthetic skin and flesh properties. The detector records have no measured sugar labels. The ML lessons use an independent synthetic dataset of 120 spectra at 51 wavelengths. Four batches (80 samples) form the calibration set and two batches (40 samples) form the holdout set. These examples cannot establish accuracy for real fruit soluble solids content.

## Run locally

- **Offline lessons** — [Download the HTML](https://github.com/rubbishbro/Optical-Fruit-Simulation/releases/latest/download/Fruitsim-Studio.html) and open it in a browser with WebGL 2 support.
- **Read saved experiments** — Extract the [deployment ZIP](https://github.com/rubbishbro/Optical-Fruit-Simulation/releases/latest/download/Fruitsim-Studio.zip). With Python 3.11+ installed, launch `start.cmd` on Windows or `sh start.sh` on Linux or macOS. Open [localhost](http://127.0.0.1:8080/), click 读取 Run and enter `traced-05`, `ring-05` or `trial-08`. Compare the saved paths with the full detection counts at 900 nm.
- **Build from source** — With Node.js 22, run the commands below from the repository root. Open `static/index.html` in the Studio directory. For static hosting use `npm run build -- --static` to hide the local Run controls.

```sh
cd apps/fruitsim_studio
npm ci
npm run build
npm test
```

See the [CLI reference](docs/cli.md) for the CPU simulation, CUDA options, ring scans and Python training. The [architecture guide](docs/architecture.md) describes module boundaries.

## Help improve the lab

[Share a teaching observation](https://github.com/rubbishbro/Optical-Fruit-Simulation/issues/new?template=lesson.yml), [report a bug](https://github.com/rubbishbro/Optical-Fruit-Simulation/issues/new?template=bug.yml) or [contribute a change](CONTRIBUTING.md). If you find the lab useful, star the repository to find it again. Released under the [MIT license](LICENSE).
