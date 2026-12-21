#!/bin/sh
# Das Gradle-Projekt liegt in android/. Die gemeinsamen Rosenweg-Workflows (Website
# android-release.yml) rufen ./gradlew im Repo-Wurzelordner auf; dieser Aufruf reicht weiter.
dir=$(cd "$(dirname "$0")" && pwd)
exec "$dir/android/gradlew" -p "$dir/android" "$@"
