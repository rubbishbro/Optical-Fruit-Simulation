#include "fruitsim/runtime/cpu_backend.hpp"
#include "fruitsim/runtime/statistics.hpp"
#include "fruitsim/transport/trace_sampling.hpp"

#include <algorithm>
#include <condition_variable>
#include <mutex>
#include <optional>
#include <future>
#include <thread>

namespace fruitsim {

namespace {

struct CompletedBatch {
    BatchResult scores;
    std::vector<DetectorHit> hits;
};

// Workers can finish out of order. A bounded window keeps a slow batch from
// pinning every later batch in memory. Only the ordered reducer calls consume.
template<class Compute, class Consume>
void run_batches(std::size_t count, std::size_t workers, const std::atomic_bool* cancel,
    Compute compute, Consume consume)
{
    const auto cancelled = [&] { return cancel && cancel->load(); };
    if (workers == 1) {
        for (std::size_t i = 0; i < count && !cancelled(); ++i) consume(compute(i));
        return;
    }
    std::mutex mutex;
    std::condition_variable available;
    std::vector<std::optional<CompletedBatch>> window(std::min(count, 2 * workers));
    std::size_t next = 0;
    std::size_t merged = 0;
    bool failed = false;
    const auto worker = [&] {
        std::unique_lock<std::mutex> lock(mutex);
        try {
            while (true) {
                available.wait(lock, [&] {
                    return failed || cancelled() || next == count || next - merged < window.size();
                });
                if (failed || cancelled() || next == count) return;
                const auto index = next++;
                lock.unlock();
                auto batch = compute(index);
                lock.lock();
                if (failed) return;
                window[index % window.size()] = std::move(batch);
                while (merged < next) {
                    auto& ready = window[merged % window.size()];
                    if (!ready) break;
                    consume(*ready);
                    ready.reset();
                    ++merged;
                }
                available.notify_all();
            }
        } catch (...) {
            if (!lock.owns_lock()) lock.lock();
            failed = true;
            available.notify_all();
            throw;
        }
    };
    std::vector<std::future<void>> tasks;
    for (std::size_t i = 0; i < workers; ++i) {
        tasks.push_back(std::async(std::launch::async, worker));
    }
    for (auto& task : tasks) task.get();
}

void merge_batch(WavelengthResult& result, WavelengthStatistics& stats, const BatchResult& batch)
{
    result.photons += batch.photon_count;
    result.reflectance += batch.reflected;
    result.transmittance += batch.transmitted;
    result.discarded_weight += batch.discarded;
    result.boundary_failures += batch.boundary_failures;
    result.max_event_terminations += batch.max_event_terminations;
    result.detected_photon_count += batch.detected_photon_count;
    result.detected_weight += batch.detected_weight;
    result.detected_specular_weight += batch.detected_specular_weight;
    result.detected_diffuse_weight += batch.detected_diffuse_weight;
    stats.detected_depth_weighted_sum += batch.detected_depth_weighted_sum;
    stats.detected_total_path_weighted_sum += batch.detected_total_path_weighted_sum;
    for (std::size_t region = 0;
         region < stats.detected_path_weighted_sum_by_region.size(); ++region) {
        stats.detected_path_weighted_sum_by_region[region] +=
            batch.detected_path_weighted_sum_by_region[region];
    }
    stats.detected_zero_depth_weight += batch.detected_zero_depth_weight;
    stats.batch_reflectance.push_back(batch.reflected / batch.photon_count);
    stats.batch_transmittance.push_back(batch.transmitted / batch.photon_count);
    for (std::size_t index = 0; index < result.absorbed_by_region.size(); ++index) {
        result.absorbed_by_region[index] += batch.absorbed[index];
    }
    for (std::size_t index = 0; index < result.radial_reflectance.size(); ++index) {
        result.radial_reflectance[index] += batch.radial_reflectance[index];
    }
    for (std::size_t index = 0; index < result.absorption_grid.size(); ++index) {
        result.absorption_grid[index] += batch.absorption_grid[index];
    }
    for (std::size_t index = 0; index < stats.depth_histogram.size(); ++index) {
        stats.depth_histogram[index] += batch.depth_histogram[index];
        stats.detected_depth_histogram[index] += batch.detected_depth_histogram[index];
    }
    result.trajectories.insert(
        result.trajectories.end(), batch.trajectories.begin(), batch.trajectories.end());
}

} // namespace

SimulationResult CpuTransportBackend::run(
    const SimulationProblem& problem, const ProgressSink& progress,
    const std::atomic_bool* cancel) const
{
    problem.validate();
    const auto region_count = problem.region_count();
    const auto started = std::chrono::steady_clock::now();
    SimulationResult output;
    output.backend = name();

    const std::size_t requested_threads = problem.execution.threads == 0
        ? std::max(1U, std::thread::hardware_concurrency())
        : problem.execution.threads;
    output.runtime_metadata = {
        {"state_precision", "double"},
        {"tally_precision", "double"},
        {"reduction", "fixed_batch_order"},
        {"worker_threads", std::to_string(requested_threads)},
    };

    for (std::size_t wavelength_index = 0;
         wavelength_index < problem.spectra.size(); ++wavelength_index) {
        const std::uint64_t total = problem.execution.photons_per_wavelength;
        const std::uint64_t batch_size = problem.execution.batch_size;
        const std::size_t requested_batches = static_cast<std::size_t>(
            1 + (total - 1) / batch_size);
        const std::size_t batch_count = std::min(
            requested_batches, problem.execution.max_reduction_batches);
        WavelengthResult result;
        result.wavelength_nm = problem.spectra[wavelength_index].wavelength_nm;
        result.absorbed_by_region.assign(region_count, 0.0);
        result.radial_reflectance.assign(problem.scoring.radial_bins, 0.0);
        if (problem.scoring.grid_size > 0) {
            const std::size_t size = problem.scoring.grid_size;
            result.absorption_grid.assign(size * size * size, 0.0);
        }
        WavelengthStatistics stats(problem, problem.scoring);
        TraceSampler sampler(problem, wavelength_index);

        const auto workers = std::min(requested_threads, batch_count);
        const auto compute = [&](std::size_t index) {
            const auto first = total * index / batch_count;
            const auto end = total * (index + 1) / batch_count;
            CompletedBatch batch;
            HitSink on_hit;
            if (sampler.enabled()) {
                on_hit = [&](DetectorHit hit) {
                    if (workers == 1) sampler.consider(hit);
                    else batch.hits.push_back(hit);
                };
            }
            batch.scores = transport_batch(problem, problem.scoring, wavelength_index,
                first, end - first, on_hit);
            return batch;
        };

        run_batches(batch_count, workers, cancel, compute, [&](const CompletedBatch& batch) {
            merge_batch(result, stats, batch.scores);
            for (const auto& hit : batch.hits) sampler.consider(hit);
            if (progress) progress({wavelength_index, result.photons, total});
        });

        if (result.photons > 0) {
            stats.finalize(problem, result);
            if (result.photons == total) result.detector_trajectories = sampler.replay();
            output.wavelengths.push_back(std::move(result));
        }
        if (cancel && cancel->load()) break;
    }

    output.finish(problem, cancel && cancel->load());
    output.elapsed_seconds = std::chrono::duration<double>(
        std::chrono::steady_clock::now() - started).count();
    return output;
}

} // namespace fruitsim
