#!/bin/sh
# GitHub does not render PlantUML, so the SVGs are committed next to their sources.
set -eu
cd "$(dirname "$0")/../use-cases/diagrams"
plantuml -failfast2 -tsvg -nometadata ./*.puml
