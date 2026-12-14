#pragma once

#include "fruitsim/geometry/geometry.hpp"
#include "fruitsim/optics/optics.hpp"
#include "fruitsim/transport/detector.hpp"
#include "fruitsim/transport/source.hpp"

#include <atomic>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <optional>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

namespace fruitsim {

struct SpectralMedium {
    double wavelength_nm = 0.0;
    std::vector<OpticalProperties> regions;
};

struct ScoringOptions {
    std::size_t radial_bins = 32;
    double radial_max_mm = 40.0;
    std::size_t grid_size = 0;
    std::size_t depth_bins = 64;
    std::size_t trajectory_limit = 0;
    std::size_t detector_trajectory_limit = 0;
    std::string trajectory_mode = "all";
};

struct ExecutionOptions {
    std::uint64_t photons_per_wavelength = 10000;
    std::uint64_t seed = 20260819;
    std::size_t threads = 0;
    std::size_t batch_size = 1024;
    std::size_t max_reduction_batches = 256;
    std::uint32_t max_events = 100000;
    double roulette_threshold = 1.0e-4;
    double roulette_survival = 0.1;
    double boundary_epsilon_mm = 1.0e-7;
    std::string backend = "cpu";
};

struct MeshSampling {
    std::uint64_t seed;
    std::uint64_t sample_id;
    std::size_t active_modes;
    double sigma_clip;
    double skin_thickness_mm;
    std::string model_sha256;
};

struct SimulationMetadata {
    std::string session_id = "fruitsim";
    std::string cultivar = "unknown";
    std::string dataset_id = "unknown";
    std::string source_type = "unknown";
    std::string transport_mode = "scalar";
    std::vector<std::string> assumptions;
    std::optional<MeshSampling> mesh_sampling;
};

struct Scene {
    double exterior_refractive_index = 1.0;
    PhotonSource source;
    CircularDetector detector;
    std::vector<SpectralMedium> spectra;

    Scene(Geometry geometry, std::vector<std::string> region_names)
        : geometry_(std::make_shared<const Geometry>(std::move(geometry))),
          region_names_(std::move(region_names))
    {
        if (region_names_.size() != geometry_->region_count()) {
            throw std::invalid_argument("Each geometry region requires one name");
        }
        for (std::size_t i = 0; i < region_names_.size(); ++i) {
            const auto& name = region_names_[i];
            if (name.empty() || name == "total" || name.find_first_of(",\"\r\n") != std::string::npos) {
                throw std::invalid_argument("Invalid or reserved region name at index " + std::to_string(i));
            }
            for (std::size_t j = 0; j < i; ++j) {
                if (name == region_names_[j]) {
                    throw std::invalid_argument("Duplicate region '" + name + "' at indices "
                        + std::to_string(j) + " and " + std::to_string(i));
                }
            }
        }
    }

    [[nodiscard]] const Geometry& geometry() const { return *geometry_; }

    // The same inner-to-outer indices select materials, tallies and CSV columns.
    [[nodiscard]] std::size_t region_count() const { return region_names_.size(); }
    [[nodiscard]] const std::string& region_name(std::size_t index) const
    {
        return region_names_.at(index);
    }

private:
    // Copies of a problem share the immutable mesh and its acceleration structure.
    std::shared_ptr<const Geometry> geometry_;
    std::vector<std::string> region_names_;
};

// Keep the original field access for callers. Transport accepts the narrower Scene.
struct SimulationProblem : Scene {
    using Scene::Scene;
    ScoringOptions scoring;
    ExecutionOptions execution;
    SimulationMetadata metadata;

    void validate() const;
    // Check the selected implementation, including calls bypassing the CLI.
    void validate_backend(const std::string& backend) const;
};

struct PhotonState {
    Vec3 position_mm{};
    Vec3 direction{0.0, 0.0, 1.0};
    double weight = 1.0;
    int region = kExteriorRegion;
    std::size_t wavelength_index = 0;
    std::uint64_t photon_id = 0;
    std::uint32_t event_count = 0;
    bool entered_tissue = false;
    bool detector_accepted = false;
    bool escaped = false;
};

struct TrajectoryPoint {
    std::uint64_t photon_id = 0;
    std::uint32_t event = 0;
    Vec3 position_mm{};
    double weight = 0.0;
    int region = kExteriorRegion;
    bool detector_accepted = false;
    bool detector_accepted_at_event = false;
};

struct WavelengthResult {
    double wavelength_nm = 0.0;
    std::uint64_t photons = 0;
    double reflectance = 0.0;
    double transmittance = 0.0;
    std::vector<double> absorbed_by_region;
    double discarded_weight = 0.0;
    std::uint64_t boundary_failures = 0;
    std::uint64_t max_event_terminations = 0;
    double energy_residual = 0.0;
    double reflectance_standard_error = 0.0;
    double transmittance_standard_error = 0.0;
    std::vector<double> radial_reflectance;
    std::vector<double> absorption_grid;
    double penetration_q50_mm = 0.0;
    double penetration_q90_mm = 0.0;
    std::uint64_t detected_photon_count = 0;
    double detected_weight = 0.0;
    double detected_specular_weight = 0.0;
    double detected_diffuse_weight = 0.0;
    double detection_efficiency = 0.0;
    double detected_reflectance = 0.0;
    double detected_penetration_mean_mm = 0.0;
    double detected_penetration_median_mm = 0.0;
    double weighted_mean_total_path_mm = 0.0;
    std::vector<double> weighted_mean_path_by_region_mm;
    std::vector<double> path_fraction_by_region;
    // Compatibility fields derived from the generic region arrays by name.
    double weighted_mean_skin_path_mm = 0.0;
    double weighted_mean_flesh_path_mm = 0.0;
    double skin_path_fraction = 0.0;
    double flesh_path_fraction = 0.0;
    std::vector<TrajectoryPoint> trajectories;
    std::vector<std::vector<TrajectoryPoint>> detector_trajectories;
};

enum class RunStatus { completed, cancelled, failed };

struct SimulationResult {
    std::string backend;
    double elapsed_seconds = 0.0;
    std::map<std::string, std::string> runtime_metadata;
    std::vector<WavelengthResult> wavelengths;
    RunStatus status = RunStatus::failed;
    std::size_t planned_wavelengths = 0;
    std::uint64_t planned_photons_per_wavelength = 0;

    [[nodiscard]] bool complete_for(const SimulationProblem& problem) const;
    void finish(const SimulationProblem& problem, bool cancelled);

};

struct ProgressUpdate {
    std::size_t wavelength_index = 0;
    std::uint64_t completed_photons = 0;
    std::uint64_t total_photons = 0;
};

using ProgressSink = std::function<void(const ProgressUpdate&)>;

class ITransportBackend {
public:
    virtual ~ITransportBackend() = default;
    virtual SimulationResult run(
        const SimulationProblem& problem, const ProgressSink& progress = {},
        const std::atomic_bool* cancel = nullptr) const = 0;
    [[nodiscard]] virtual std::string name() const = 0;
};

} // namespace fruitsim
