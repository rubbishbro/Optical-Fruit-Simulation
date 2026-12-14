#include "snapshot.hpp"

#include "fruitsim/io/result_writer.hpp"

#include <fstream>
#include <nlohmann/json.hpp>
#include <openssl/evp.h>
#include <stdexcept>

namespace fruitsim {

std::string sha256(const std::string& bytes)
{
    unsigned char hash[EVP_MAX_MD_SIZE];
    unsigned int size = 0;
    if (EVP_Digest(bytes.data(), bytes.size(), hash, &size, EVP_sha256(), nullptr) != 1) {
        throw std::runtime_error("Cannot hash simulation inputs");
    }
    constexpr char hex[] = "0123456789abcdef";
    std::string digest;
    for (unsigned int i = 0; i < size; ++i) {
        digest += hex[hash[i] >> 4];
        digest += hex[hash[i] & 15];
    }
    return digest;
}

namespace {
using Json = nlohmann::json;

Json vector_mm(const Vec3& v)
{
    return {v.x(), v.y(), v.z()};
}

Json surface(const StatisticalShapeMesh& mesh)
{
    Json vertices = Json::array();
    for (const auto& vertex : mesh.vertices_mm) vertices.push_back(vector_mm(vertex));
    return {{"vertices_mm", std::move(vertices)}, {"faces", mesh.faces}};
}

Json domain_inputs(const SimulationProblem& problem)
{
    const auto& geometry = problem.geometry();
    const auto* mesh = geometry.mesh();
    Json layers = Json::array();
    for (std::size_t i = 0; i < problem.region_count(); ++i) {
        Json layer{{"name", problem.region_name(i)}};
        if (!mesh) layer["outer_radius_mm"] = geometry.sphere().radii_mm()[i];
        layers.push_back(std::move(layer));
    }
    Json domain{{"type", mesh ? "statistical_mesh" : "layered_sphere"},
        {"center_mm", vector_mm(geometry.center())}, {"layers_inner_to_outer", std::move(layers)},
        {"exterior_refractive_index", problem.exterior_refractive_index}};
    if (mesh) {
        // Preserve the exact surfaces, including meshes constructed directly by C++ callers.
        domain["surfaces"]["outer"] = surface(mesh->outer_mesh());
        domain["surfaces"]["inner"] = surface(mesh->inner_mesh());
        if (const auto& sampling = problem.metadata.mesh_sampling) {
            domain["shape_seed"] = sampling->seed;
            domain["shape_sample_id"] = sampling->sample_id;
            domain["active_modes"] = sampling->active_modes;
            domain["sigma_clip"] = sampling->sigma_clip;
            domain["skin_thickness_mm"] = sampling->skin_thickness_mm;
            domain["model_sha256"] = sampling->model_sha256;
        }
    }
    return domain;
}

Json source_inputs(const PhotonSource& source)
{
    Json out{{"type", source.type}, {"direction", vector_mm(source.direction)}};
    if (source.type == "ring") {
        out["center_mm"] = vector_mm(source.position_mm);
        out["plane_normal"] = vector_mm(source.ring_plane_normal);
        out["ring_radius_mm"] = source.ring_radius_mm;
        out["ring_width_mm"] = source.ring_width_mm;
        out["direction_mode"] = source.direction_mode;
        out["target_mm"] = vector_mm(source.target_mm);
        out["spatial_sampling"] = source.spatial_sampling;
    } else {
        out["position_mm"] = vector_mm(source.position_mm);
        if (source.type == "gaussian") out["sigma_mm"] = source.gaussian_sigma_mm;
    }
    return out;
}

Json spectra_inputs(const Scene& scene)
{
    Json spectra = Json::array();
    for (const auto& spectrum : scene.spectra) {
        Json regions;
        for (std::size_t i = 0; i < scene.region_count(); ++i) {
            const auto& m = spectrum.regions.at(i);
            regions[scene.region_name(i)] = {{"mu_a_mm_inv", m.mu_a_mm_inv},
                {"mu_s_mm_inv", m.mu_s_mm_inv}, {"g", m.g}, {"refractive_index", m.refractive_index}};
        }
        spectra.push_back({{"wavelength_nm", spectrum.wavelength_nm}, {"regions", std::move(regions)}});
    }
    return spectra;
}
} // namespace

std::string write_effective_config(const SimulationProblem& p, const std::string& backend,
    const std::filesystem::path& path)
{
    const auto& e = p.execution;
    const auto& s = p.scoring;
    const auto& m = p.metadata;
    Json config{{"schema_version", 1}, {"domain", domain_inputs(p)},
        {"source", source_inputs(p.source)}, {"spectra", spectra_inputs(p)}};
    config["session"] = {{"id", m.session_id}, {"cultivar", m.cultivar},
        {"dataset_id", m.dataset_id}, {"source_type", m.source_type}, {"assumptions", m.assumptions},
        {"normalized_directions", true}, {"transport_mode", m.transport_mode}, {"backend", backend}, {"seed", e.seed},
        {"photons_per_wavelength", e.photons_per_wavelength}, {"threads", e.threads},
        {"batch_size", e.batch_size}, {"max_reduction_batches", e.max_reduction_batches},
        {"max_events", e.max_events}, {"boundary_epsilon_mm", e.boundary_epsilon_mm}};
    config["roulette"] = {{"threshold", e.roulette_threshold},
        {"survival_probability", e.roulette_survival}};
    config["scoring"] = {{"radial_bins", s.radial_bins}, {"radial_max_mm", s.radial_max_mm},
        {"grid_size", s.grid_size}, {"depth_bins", s.depth_bins}, {"trajectory_mode", s.trajectory_mode},
        {"trajectory_limit", s.trajectory_limit}, {"detector_trajectory_limit", s.detector_trajectory_limit}};
    const auto& d = p.detector;
    if (d.enabled) {
        Json detector{{"enabled", true}, {"type", d.type}, {"center_mm", vector_mm(d.center_mm)},
            {"axis", vector_mm(d.axis)}, {"radius_mm", d.radius_mm}};
        if (d.numerical_aperture >= 0.0) detector["numerical_aperture"] = d.numerical_aperture;
        else detector["acceptance_half_angle_deg"] = d.acceptance_half_angle_deg;
        config["instrument"]["detector"] = std::move(detector);
    }
    const auto bytes = config.dump(2) + '\n';
    std::ofstream output(path, std::ios::binary);
    output.exceptions(std::ios::badbit | std::ios::failbit);
    output << bytes;
    output.close();
    return sha256(bytes);
}

} // namespace fruitsim
