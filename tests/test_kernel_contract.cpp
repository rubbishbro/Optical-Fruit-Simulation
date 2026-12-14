#include "fruitsim/io/result_writer.hpp"
#include "fruitsim/runtime/cpu_backend.hpp"
#include "fruitsim/runtime/statistics.hpp"
#include "fruitsim/transport/monte_carlo.hpp"

#include <atomic>
#include <filesystem>
#include <stdexcept>

namespace {
using namespace fruitsim;

void check(bool ok)
{
    if (!ok) throw std::runtime_error("Kernel contract check failed");
}

void check_cancel(const SimulationProblem& problem, std::uint64_t after)
{
    CpuTransportBackend cpu;
    std::atomic_bool stop{after == 0};
    auto run = cpu.run(problem, [&](const ProgressUpdate& p) {
        if (p.wavelength_index * p.total_photons + p.completed_photons == after) stop = true;
    }, &stop);
    check(stop && run.planned_wavelengths == 2 && run.planned_photons_per_wavelength == 512);
    check(run.wavelengths.size() == (after + 511) / 512);
    if (after == 1024) {
        check(run.complete_for(problem));
        --run.wavelengths.back().photons;
        check(!run.complete_for(problem));
        run.finish(problem, false);
        check(run.status == RunStatus::failed);
    } else {
        check(run.status == RunStatus::cancelled && !run.complete_for(problem));
        if (after) check(run.wavelengths.back().photons == after);
    }
    const std::filesystem::path target = "incomplete-output";
    try {
        write_simulation_results(problem, run, target);
    } catch (const std::invalid_argument&) {
        check(!std::filesystem::exists(target));
        return;
    }
    throw std::runtime_error("Incomplete result was exported");
}

void check_statistics(const SimulationProblem& problem)
{
    WavelengthStatistics stats(problem, problem.scoring);
    WavelengthResult w;
    w.photons = 4;
    w.reflectance = 2;
    w.transmittance = 1;
    w.absorbed_by_region = {1};
    w.detected_specular_weight = 1;
    w.detected_diffuse_weight = 1;
    stats.detected_zero_depth_weight = 1;
    stats.detected_depth_histogram.at(1) = 1;
    stats.detected_depth_weighted_sum = 2;
    stats.detected_total_path_weighted_sum = 6;
    stats.detected_path_weighted_sum_by_region = {6};
    stats.finalize(problem, w);
    check(w.reflectance == 0.5 && w.transmittance == 0.25 && w.energy_residual == 0);
    check(w.detected_weight == 2 && w.detection_efficiency == 0.5);
    check(w.detected_penetration_mean_mm == 1 && w.detected_penetration_median_mm == 0);
    check(w.weighted_mean_flesh_path_mm == 3 && w.flesh_path_fraction == 1);
}
} // namespace

int main()
{
    using namespace fruitsim;
    SimulationProblem p{LayeredSphere{{}, {10.0}}, {"flesh"}};
    p.source.position_mm = {0, 0, -12};
    p.spectra = {{800, {{0.05, 0, 0, 1}}}, {900, {{0.04, 0, 0, 1}}}};
    p.execution.seed = 1234;
    p.execution.threads = 1;
    p.execution.photons_per_wavelength = 512;
    p.execution.batch_size = 128;
    for (auto after : {0, 128, 512, 1024}) check_cancel(p, after);
    check_statistics(p);

    // More batches than window slots. Progress is serialized in batch order,
    // and an exception from the callback must reach the caller without hanging.
    auto parallel = p;
    parallel.execution.threads = 4;
    parallel.execution.batch_size = 8;
    std::atomic_bool stop{false};
    std::uint64_t last = 0;
    CpuTransportBackend cpu;
    const auto cancelled = cpu.run(parallel, [&](const ProgressUpdate& update) {
        check(update.wavelength_index == 0 && update.completed_photons == last + 8);
        last = update.completed_photons;
        if (last == 80) stop = true;
    }, &stop);
    check(cancelled.status == RunStatus::cancelled && last >= 80 && last <= 136);
    check(cancelled.wavelengths.at(0).photons == last);
    bool caught = false;
    try {
        (void)cpu.run(parallel, [](const ProgressUpdate&) { throw std::logic_error("progress"); });
    } catch (const std::logic_error&) {
        caught = true;
    }
    check(caught);

    p.spectra = {{800, {{0, 0, 0, 1.5}}}};
    p.detector.enabled = true;
    p.detector.center_mm = {0, 0, -10.1};
    p.detector.radius_mm = 100;
    p.detector.acceptance_half_angle_deg = 90;
    p.scoring.detector_trajectory_limit = 1;
    const auto batch = simulate_batch(p, 0, 0, 512);
    check(batch.detected_photon_count > 512 && batch.detector_trajectories.size() == 1);
    const auto run = CpuTransportBackend{}.run(p);
    check(run.complete_for(p));
    const auto& rays = run.wavelengths.front().detector_trajectories;
    check(rays.size() == 1 && rays.front().front().detector_accepted);
    check(rays.front().front().photon_id == batch.detector_trajectories.front().front().photon_id);
}
