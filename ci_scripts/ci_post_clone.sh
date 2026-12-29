#!/bin/sh
set -eu

repository_path="${CI_PRIMARY_REPOSITORY_PATH:?Xcode Cloud checkout path is required}"
cd "$repository_path"
[ -f project.yml ] || { echo "error: project.yml is missing." >&2; exit 1; }

export HOMEBREW_NO_AUTO_UPDATE=1
export HOMEBREW_NO_INSTALL_UPGRADE=1
export HOMEBREW_NO_ANALYTICS=1

if ! command -v xcodegen >/dev/null 2>&1; then
    if command -v brew >/dev/null 2>&1; then
        brew_path="$(command -v brew)"
    elif [ -x /opt/homebrew/bin/brew ]; then
        brew_path=/opt/homebrew/bin/brew
    elif [ -x /usr/local/bin/brew ]; then
        brew_path=/usr/local/bin/brew
    else
        echo "error: XcodeGen is unavailable and Homebrew was not found." >&2
        exit 1
    fi
    "$brew_path" install xcodegen
    PATH="$("$brew_path" --prefix)/bin:$PATH"
    export PATH
fi

xcodegen --version
xcodegen generate --spec project.yml

project=Scientifica.xcodeproj/project.pbxproj
scheme=Scientifica.xcodeproj/xcshareddata/xcschemes/Scientifica.xcscheme
[ -s "$project" ] && [ -s "$scheme" ] || {
    echo "error: XcodeGen did not produce Scientifica.xcodeproj and shared scheme." >&2
    exit 1
}
