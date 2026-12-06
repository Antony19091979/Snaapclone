# CMake — compile la passerelle JNI vers Node.js embarqué.
# Les en-têtes de nodejs-mobile sont extraits par la CI dans ../nodejs-mobile.
cmake_minimum_required(VERSION 3.18)
project(snaap_node)

set(CMAKE_CXX_STANDARD 17)

add_library(snaap_node SHARED node_runner.cpp)

# En-têtes Node (node.h) fournis par nodejs-mobile
target_include_directories(snaap_node PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}/../nodejs-mobile/include/node)

# libnode.so est déjà dans jniLibs (libnode/<abi>/libnode.so)
find_library(NODE_LIB node
    PATHS ${CMAKE_CURRENT_SOURCE_DIR}/../libnode/${ANDROID_ABI}
    NO_DEFAULT_PATH)

if(NODE_LIB)
    target_link_libraries(snaap_node ${NODE_LIB} log)
else()
    # La CI place les libs sous jniLibs : le lien est fait à l'empaquetage.
    target_link_libraries(snaap_node node log)
endif()
