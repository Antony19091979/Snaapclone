// node_runner.cpp — passerelle JNI entre Java et le Node.js embarqué.
//
// On suit exactement le schéma de référence de nodejs-mobile (plugin Cordova) :
//   * argv doit être CONTIGU en mémoire (libuv/Node le suppose) ;
//   * NODE_PATH doit pointer sur le dossier contenant node_modules ;
//   * stdout/stderr sont redirigés vers logcat, sinon on ne voit aucune erreur.
// Sans ces trois points, node::Start peut s'arrêter immédiatement, sans aucun
// message : c'est précisément le genre de panne muette qu'on veut éliminer.
#include <jni.h>
#include <android/log.h>
#include <pthread.h>
#include <unistd.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>

#include <node.h>

#define LOG_TAG "SnaapNode"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

namespace {

// --- Redirection stdout/stderr vers logcat (indispensable au diagnostic) ---
int g_stdout_pipe[2] = {-1, -1};
int g_stderr_pipe[2] = {-1, -1};

void* pump(void* arg) {
    int fd = *static_cast<int*>(arg);
    int level = (arg == &g_stderr_pipe[0]) ? ANDROID_LOG_ERROR : ANDROID_LOG_INFO;
    char buffer[2048];
    ssize_t read_size;
    while ((read_size = read(fd, buffer, sizeof(buffer) - 1)) > 0) {
        if (buffer[read_size - 1] == '\n') --read_size;
        buffer[read_size] = '\0';
        __android_log_write(level, LOG_TAG, buffer);
    }
    return nullptr;
}

void redirect_output_to_logcat() {
    setvbuf(stdout, nullptr, _IONBF, 0);
    setvbuf(stderr, nullptr, _IONBF, 0);

    if (pipe(g_stdout_pipe) == 0) {
        dup2(g_stdout_pipe[1], STDOUT_FILENO);
        pthread_t thread;
        if (pthread_create(&thread, nullptr, pump, &g_stdout_pipe[0]) == 0) {
            pthread_detach(thread);
        }
    } else {
        LOGE("stdout : redirection impossible");
    }

    if (pipe(g_stderr_pipe) == 0) {
        dup2(g_stderr_pipe[1], STDERR_FILENO);
        pthread_t thread;
        if (pthread_create(&thread, nullptr, pump, &g_stderr_pipe[0]) == 0) {
            pthread_detach(thread);
        }
    } else {
        LOGE("stderr : redirection impossible");
    }
}

}  // namespace

extern "C" {

JNIEXPORT jint JNICALL
Java_fr_snaap_messagerie_NodeBridge_nativeStartNode(JNIEnv* env, jclass clazz, jobjectArray argvArray) {
    (void) clazz;
    if (argvArray == nullptr) return -1;
    const jsize count = env->GetArrayLength(argvArray);
    if (count <= 0) return -1;

    // Node/libuv attend tous les arguments dans UN SEUL bloc contigu.
    int total = 0;
    for (jsize i = 0; i < count; i++) {
        jstring arg = static_cast<jstring>(env->GetObjectArrayElement(argvArray, i));
        if (arg == nullptr) return -1;
        const char* utf = env->GetStringUTFChars(arg, nullptr);
        total += static_cast<int>(strlen(utf)) + 1;
        env->ReleaseStringUTFChars(arg, utf);
        env->DeleteLocalRef(arg);
    }

    char* buffer = static_cast<char*>(calloc(static_cast<size_t>(total), 1));
    if (buffer == nullptr) return -1;

    char** argv = static_cast<char**>(calloc(static_cast<size_t>(count) + 1, sizeof(char*)));
    if (argv == nullptr) {
        free(buffer);
        return -1;
    }

    char* cursor = buffer;
    for (jsize i = 0; i < count; i++) {
        jstring arg = static_cast<jstring>(env->GetObjectArrayElement(argvArray, i));
        const char* utf = env->GetStringUTFChars(arg, nullptr);
        const size_t length = strlen(utf);
        memcpy(cursor, utf, length);
        env->ReleaseStringUTFChars(arg, utf);
        env->DeleteLocalRef(arg);
        argv[i] = cursor;
        cursor += length + 1;  // le zéro final est déjà là (calloc)
    }
    argv[count] = nullptr;

    redirect_output_to_logcat();
    LOGI("node::Start argc=%d argv[0]=%s argv[1]=%s", static_cast<int>(count), argv[0],
         count > 1 ? argv[1] : "(aucun)");

    const int code = node::Start(static_cast<int>(count), argv);
    LOGI("node::Start terminé avec le code %d", code);

    // Le processus Node ne devrait jamais rendre la main ; si cela arrive, on
    // ne libère rien : Node peut encore avoir des pointeurs sur argv.
    return code;
}

// Conservée pour compatibilité : l'initialisation réelle est faite en Java.
JNIEXPORT void JNICALL
Java_fr_snaap_messagerie_NodeBridge_nativeInit(JNIEnv* env, jclass clazz) {
    (void) env;
    (void) clazz;
}

}  // extern "C"
