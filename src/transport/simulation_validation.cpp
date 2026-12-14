#include "fruitsim/transport/simulation.hpp"

#include <stdexcept>

namespace fruitsim {

namespace {

void validate_source(const PhotonSource& source)
{
    if (source.direction.squared_norm() == 0.0) {
        throw std::invalid_argument("Source direction cannot be zero");
    }
    const bool known_type = source.type == "pencil" || source.type == "gaussian"
        || source.type == "ring";
    const bool invalid_sigma = source.gaussian_sigma_mm < 0.0
        || (source.type == "gaussian" && source.gaussian_sigma_mm == 0.0);
    if (!known_type || invalid_sigma) {
        throw std::invalid_argument(
            "Source must be pencil, gaussian with positive sigma, or ring");
    }
    if (source.type != "ring") return;

    if (source.ring_plane_normal.squared_norm() == 0.0
        || source.ring_radius_mm <= 0.0 || source.ring_width_mm < 0.0
        || source.ring_width_mm > 2.0 * source.ring_radius_mm) {
        throw std::invalid_argument(
            "Ring source requires a nonzero plane normal, positive radius, and width in [0, 2*radius]");
    }
    if (source.direction_mode != "fixed" && source.direction_mode != "aim_at") {
        throw std::invalid_argument("Ring direction_mode must be fixed or aim_at");
    }
    if ((source.ring_width_mm == 0.0 && source.spatial_sampling != "uniform_azimuth")
        || (source.ring_width_mm > 0.0 && source.spatial_sampling != "uniform_area")) {
        throw std::invalid_argument(
            "Ring spatial_sampling must be uniform_azimuth for a zero-width ring "
            "or uniform_area for an annulus");
    }
}

void validate_detector(const CircularDetector& detector)
{
    if (!detector.enabled) return;
    if (detector.type != "circular"
        || detector.axis.squared_norm() == 0.0 || detector.radius_mm <= 0.0
        || detector.acceptance_half_angle_deg < 0.0
        || detector.acceptance_half_angle_deg > 90.0) {
        throw std::invalid_argument(
            "Enabled detector must be circular with positive radius and acceptance in [0, 90] degrees");
    }
}

void validate_execution(const ExecutionOptions& execution)
{
    if (execution.photons_per_wavelength == 0 || execution.batch_size == 0
        || execution.max_reduction_batches == 0 || execution.max_events == 0) {
        throw std::invalid_argument("Photon and batch counts must be positive");
    }
    if (execution.boundary_epsilon_mm <= 0.0) {
        throw std::invalid_argument("boundary_epsilon_mm must be positive");
    }
    if (execution.roulette_threshold < 0.0 || execution.roulette_survival <= 0.0
        || execution.roulette_survival > 1.0) {
        throw std::invalid_argument("Invalid roulette settings");
    }
}

void validate_scoring(const ScoringOptions& scoring)
{
    if (scoring.radial_bins == 0 || scoring.radial_max_mm <= 0.0
        || scoring.depth_bins == 0) {
        throw std::invalid_argument("Scoring bin counts and ranges must be positive");
    }
    if (scoring.trajectory_mode != "all"
        && scoring.trajectory_mode != "detector_only") {
        throw std::invalid_argument("scoring.trajectory_mode must be all or detector_only");
    }
}

} // namespace

void SimulationProblem::validate() const
{
    if (metadata.transport_mode != "scalar") {
        throw std::invalid_argument("Only scalar transport_mode is currently supported");
    }
    if (spectra.empty()) {
        throw std::invalid_argument("At least one wavelength is required");
    }

    validate_source(source);
    validate_detector(detector);
    if (exterior_refractive_index <= 0.0) {
        throw std::invalid_argument("Exterior refractive index must be positive");
    }

    validate_execution(execution);
    validate_scoring(scoring);

    for (const auto& spectrum : spectra) {
        if (spectrum.wavelength_nm <= 0.0
            || spectrum.regions.size() != region_count()) {
            throw std::invalid_argument("Each wavelength must define every region");
        }
        for (std::size_t region = 0; region < spectrum.regions.size(); ++region) {
            spectrum.regions[region].validate(region_name(region));
        }
    }
}

void SimulationProblem::validate_backend(const std::string& backend) const
{
    if (backend == "cpu") return;
    if (backend != "cuda") {
        throw std::invalid_argument("Unknown backend: " + backend);
    }
    if (geometry().mesh()) {
        throw std::invalid_argument("CUDA does not support statistical_mesh. Use --backend cpu.");
    }
    if (scoring.detector_trajectory_limit > 0 || scoring.trajectory_mode == "detector_only") {
        throw std::invalid_argument(
            "CUDA does not support detector_trajectory_limit or detector_only. Use --backend cpu.");
    }
}

bool SimulationResult::complete_for(const SimulationProblem& problem) const
{
    if (status != RunStatus::completed || wavelengths.size() != problem.spectra.size()
        || planned_wavelengths != wavelengths.size()
        || planned_photons_per_wavelength != problem.execution.photons_per_wavelength) {
        return false;
    }
    for (std::size_t i = 0; i < wavelengths.size(); ++i) {
        if (wavelengths[i].photons != planned_photons_per_wavelength
            || wavelengths[i].wavelength_nm != problem.spectra[i].wavelength_nm) return false;
    }
    return true;
}

void SimulationResult::finish(const SimulationProblem& problem, bool cancelled)
{
    planned_wavelengths = problem.spectra.size();
    planned_photons_per_wavelength = problem.execution.photons_per_wavelength;
    status = RunStatus::completed;
    // A late cancellation must not invalidate an already complete acquisition.
    if (!complete_for(problem)) status = cancelled ? RunStatus::cancelled : RunStatus::failed;
}

} // namespace fruitsim
