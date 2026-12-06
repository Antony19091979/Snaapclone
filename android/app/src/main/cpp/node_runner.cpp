// node_runner.cpp — appelle Node.js embarqué (binaire nodejs-mobile).
//
// nodejs-mobile fournit libnode.so et expose `node::Start(int, char**)`.
// On lui passe simplement nos arguments : le serveur Snaap démarre alors comme
// sur un ordinateur, sans modifier une ligne de son code.
#include <jni.h>
#include <cstring>
#include <node.h>

extern "C" {

// Point d'entrée appelé depuis le Java (JNI).
JNIEXPORT jint JNICALL
Java_fr_snaap_messagerie_NodeBridge_nativeStartNode(JNIEnv* env, jclass clazz, jobjectArray argvArray) {
    (void) clazz;
    jsize count = env->GetArrayLength(argvArray);
    char** argv = new char*[count + 1];
    for (jsize i = 0; i < count; i++) {
        jstring js = (jstring) env->GetObjectArrayElement(argvArray, i);
        const char* utf = env->GetStringUTFChars(js, nullptr);
        // Node garde les pointeurs pendant toute sa durée de vie : on duplique.
        char* copy = new char[strlen(utf) + 1];
        strcpy(copy, utf);
        argv[i] = copy;
        env->ReleaseStringUTFChars(js, utf);
        env->DeleteLocalRef(js);
    }
    argv[count] = nullptr;

    // Node.js attend un chemin d'exécutable en argv[0].
    int code = node::Start(static_cast<int>(count), argv);

    for (jsize i = 0; i < count; i++) delete[] argv[i];
    delete[] argv;
    return code;
}

// Deuxième point d'entrée : appelé par le C initial (compatibilité).
JNIEXPORT void JNICALL
Java_fr_snaap_messagerie_NodeBridge_nativeInit(JNIEnv* env, jclass clazz) {
    (void) env;
    (void) clazz;
}

} // extern "C"
