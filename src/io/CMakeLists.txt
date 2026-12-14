find_package(OpenSSL REQUIRED COMPONENTS Crypto)
add_library(fruitsim_io
    config_loader.cpp
    snapshot.cpp
    result_writer.cpp
    statistical_shape_loader.cpp
)
add_library(fruitsim::io ALIAS fruitsim_io)
target_compile_features(fruitsim_io PUBLIC cxx_std_17)
target_include_directories(fruitsim_io PUBLIC ${PROJECT_SOURCE_DIR}/include)
target_link_libraries(fruitsim_io PUBLIC fruitsim::runtime nlohmann_json::nlohmann_json)
fruitsim_set_warnings(fruitsim_io)

target_link_libraries(fruitsim_io PRIVATE OpenSSL::Crypto)
target_compile_definitions(fruitsim_io PUBLIC
    FRUITSIM_COMPILER="${CMAKE_CXX_COMPILER_ID} ${CMAKE_CXX_COMPILER_VERSION}"
    FRUITSIM_VERSION="${PROJECT_VERSION}"
)
