#!/usr/bin/env bash
# Source dari mana saja: source scripts/lab-env.sh (zsh/bash).
# Nilai khusus klaster dibaca dari $LAB_HOME/cluster.env agar tidak masuk Git.

if [[ -n ${ZSH_VERSION:-} ]]; then
  _lab_env_dir="${${(%):-%x}:A:h}"
else
  _lab_env_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi
export LAB_HOME="${LAB_HOME:-$HOME/.local/share/rabbitlab}"
export PATH="$LAB_HOME/bin:$PATH"
if [[ ! -f "$LAB_HOME/cluster.env" ]]; then
  printf '%s\n' "File $LAB_HOME/cluster.env belum ada. Isi export LAB_ENDPOINT, LAB_CLUSTER_ID, LAB_SYSTEM_UID." >&2
  unset _lab_env_dir
  return 1
fi
source "$LAB_HOME/cluster.env"
export LAB_CONFIG="${LAB_CONFIG:-$LAB_HOME/kubeconfig}"
export LAB_CA_CERT="${LAB_CA_CERT:-$LAB_HOME/ca.crt}"
export LAB_CA_KEY="${LAB_CA_KEY:-$LAB_HOME/ca.key}"
source "$_lab_env_dir/lab-context.sh" || { unset _lab_env_dir; return 1; }
rabbitlab_kubectl() { lab_kubectl "$@"; }
rk() { rabbitlab_kubectl "$@"; }
unset _lab_env_dir
