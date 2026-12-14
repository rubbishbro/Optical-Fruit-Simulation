add_library(fruitsim_transport
    detector.cpp
    monte_carlo.cpp
    photon_scoring.cpp
    simulation_validation.cpp
    source.cpp
    trace_sampling.cpp
)
add_library(fruitsim::transport ALIAS fruitsim_transport)
target_compile_features(fruitsim_transport PUBLIC cxx_std_17)
target_include_directories(fruitsim_transport PUBLIC ${PROJECT_SOURCE_DIR}/include)
target_link_libraries(fruitsim_transport PUBLIC fruitsim::geometry fruitsim::optics)
fruitsim_set_warnings(fruitsim_transport)
