/* Copyright (c) 2026 Aulenor LLC. All rights reserved. */
/* Clean-room C-ABI header for scientifica-core (Swift XCFramework, Kotlin JNI, Python ctypes). */

#ifndef SCIENTIFICA_CORE_H
#define SCIENTIFICA_CORE_H

#ifdef __cplusplus
extern "C" {
#endif

void scientifica_free_string(char *ptr);
char *scientifica_core_version(void);
char *scientifica_eval_omni_json(const char *query_utf8);
char *scientifica_welch_json(const char *payload_utf8);
char *scientifica_meta_json(const char *studies_json);

#ifdef __cplusplus
}
#endif

#endif /* SCIENTIFICA_CORE_H */
