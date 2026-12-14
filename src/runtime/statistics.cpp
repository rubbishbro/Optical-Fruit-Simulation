#include "fruitsim/runtime/statistics.hpp"

#include <cmath>
#include <numeric>

namespace fruitsim {

namespace {

double standard_error(const std::vector<double>& values)
{
    if (values.size() < 2) {
        return 0.0;
    }
    const double mean = std::accumulate(values.begin(), values.end(), 0.0)
        / static_cast<double>(values.size());
    double sum_squared = 0.0;
    for (const double value : values) {
        const double delta = value - mean;
        sum_squared += delta * delta;
    }
    return std::sqrt(
        sum_squared / static_cast<double>(values.size() - 1)
        / static_cast<double>(values.size()));
}

double histogram_quantile(
    const std::vector<std::uint64_t>& histogram, double quantile, double max_depth)
{
    const auto total = std::accumulate(
        histogram.begin(), histogram.end(), std::uint64_t{0});
    if (total == 0) {
        return 0.0;
    }
    const std::uint64_t target = static_cast<std::uint64_t>(
        std::ceil(quantile * static_cast<double>(total)));
    std::uint64_t cumulative = 0;
    for (std::size_t index = 0; index < histogram.size(); ++index) {
        cumulative += histogram[index];
        if (cumulative >= target) {
            return (static_cast<double>(index) + 0.5)
                / static_cast<double>(histogram.size()) * max_depth;
        }
    }
    return max_depth;
}

double weighted_histogram_quantile(
    const std::vector<double>& histogram, double zero_depth_weight,
    double quantile, double max_depth)
{
    const double total = zero_depth_weight
        + std::accumulate(histogram.begin(), histogram.end(), 0.0);
    if (total <= 0.0) return 0.0;
    const double target = quantile * total;
    if (target <= zero_depth_weight) return 0.0;
    double cumulative = zero_depth_weight;
    for (std::size_t index = 0; index < histogram.size(); ++index) {
        cumulative += histogram[index];
        if (cumulative >= target) {
            return (static_cast<double>(index) + 0.5)
                / static_cast<double>(histogram.size()) * max_depth;
        }
    }
    return max_depth;
}

} // namespace

WavelengthStatistics::WavelengthStatistics(const Scene& scene, const ScoringOptions& scoring)
    : depth_histogram(scoring.depth_bins), detected_depth_histogram(scoring.depth_bins),
      detected_path_weighted_sum_by_region(scene.region_count())
{
}

void WavelengthStatistics::finalize(const Scene& scene, WavelengthResult& result) const
{
    const auto region_count = scene.region_count();
    if (result.photons > 0) {
        const double scale = 1.0 / static_cast<double>(result.photons);
        result.reflectance *= scale;
        result.transmittance *= scale;
        result.discarded_weight *= scale;
        for (double& value : result.absorbed_by_region) value *= scale;
        for (double& value : result.radial_reflectance) value *= scale;
        for (double& value : result.absorption_grid) value *= scale;
    }
    result.reflectance_standard_error = standard_error(batch_reflectance);
    result.transmittance_standard_error = standard_error(batch_transmittance);
    const double absorbed = std::accumulate(
        result.absorbed_by_region.begin(), result.absorbed_by_region.end(), 0.0);
    result.energy_residual = 1.0 - result.reflectance - result.transmittance
        - absorbed - result.discarded_weight;
    const double max_depth = scene.geometry().outer_radius_mm();
    result.penetration_q50_mm = histogram_quantile(depth_histogram, 0.5, max_depth);
    result.penetration_q90_mm = histogram_quantile(depth_histogram, 0.9, max_depth);
    result.detected_weight = result.detected_specular_weight
        + result.detected_diffuse_weight;
    if (result.photons > 0) {
        result.detection_efficiency = result.detected_weight
            / static_cast<double>(result.photons);
        result.detected_reflectance = result.detection_efficiency;
    }
    if (result.detected_weight > 0.0) {
        result.detected_penetration_mean_mm = detected_depth_weighted_sum
            / result.detected_weight;
        result.detected_penetration_median_mm = weighted_histogram_quantile(
            detected_depth_histogram, detected_zero_depth_weight, 0.5, max_depth);
        result.weighted_mean_total_path_mm = detected_total_path_weighted_sum
            / result.detected_weight;
    }
    result.weighted_mean_path_by_region_mm.assign(region_count, 0.0);
    result.path_fraction_by_region.assign(region_count, 0.0);
    for (std::size_t region = 0; region < region_count; ++region) {
        if (result.detected_weight > 0.0) {
            result.weighted_mean_path_by_region_mm[region] =
                detected_path_weighted_sum_by_region[region] / result.detected_weight;
        }
        if (detected_total_path_weighted_sum > 0.0) {
            result.path_fraction_by_region[region] =
                detected_path_weighted_sum_by_region[region]
                / detected_total_path_weighted_sum;
        }
        const auto& name = scene.region_name(region);
        if (name == "skin") {
            result.weighted_mean_skin_path_mm =
                result.weighted_mean_path_by_region_mm[region];
            result.skin_path_fraction = result.path_fraction_by_region[region];
        }
        if (name == "flesh") {
            result.weighted_mean_flesh_path_mm =
                result.weighted_mean_path_by_region_mm[region];
            result.flesh_path_fraction = result.path_fraction_by_region[region];
        }
    }
}

} // namespace fruitsim
