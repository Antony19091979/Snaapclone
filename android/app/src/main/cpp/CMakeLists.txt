# CMake — compile la passerelle JNI vers Node.js embarqué (nodejs-mobile).
#
# libnode.so est placé par la CI dans src/main/jniLibs/<abi>/libnode.so
# (emplacement standard Android : il est ainsi à la fois lié et empaqueté).
cmake_minimum_required(VERSION 3.18)
project(snaap_node CXX)

set(CMAKE_CXX_STANDARD 17)

add_library(snaap_node SHARED node_runner.cpp)

# En-têtes de Node (node.h, v8.h…) fournis par nodejs-mobile.
target_include_directories(snaap_node PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}/../nodejs-mobile/include/node)

# libnode.so : chemin absolu, pas de recherche implicite.
set(NODE_LIB "${CMAKE_CURRENT_SOURCE_DIR}/../jniLibs/${ANDROID_ABI}/libnode.so")
if(NOT EXISTS "${NODE_LIB}")
    message(FATAL_ERROR "libnode.so absent pour ${ANDROID_ABI} : ${NODE_LIB}")
endif()

target_link_libraries(snaap_node
    "${NODE_LIB}"
    log)

# libnode.so dépend de la bibliothèque C++ partagée d'Android.
set_target_properties(snaap_node PROPERTIES
    BUILD_WITH_INSTALL_RPATH TRUE
    INSTALL_RPATH "$ORIGIN")
