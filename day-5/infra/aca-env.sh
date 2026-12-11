#!/usr/bin/env bash
# Day 5 Task 3: Azure Container Apps resource group + environment.
# Region: eastasia (the student subscription blocks centralindia).
# Logs go to the existing log-quotes workspace (capped at 0.1 GB/day) instead of a new, uncapped one.
set -euo pipefail

RG=thinkschool-rg
ENV=thinkschool-env
LOCATION=eastasia

az group create -n "$RG" -l "$LOCATION" -o none

# Workspace id + key are read straight from Azure into variables; nothing is printed or saved.
WS_ID=$(az monitor log-analytics workspace show -g rg-quotes -n log-quotes --query customerId -o tsv)
WS_KEY=$(az monitor log-analytics workspace get-shared-keys -g rg-quotes -n log-quotes --query primarySharedKey -o tsv)

az containerapp env create -n "$ENV" -g "$RG" -l "$LOCATION" \
  --logs-workspace-id "$WS_ID" --logs-workspace-key "$WS_KEY" -o none

az containerapp env show -n "$ENV" -g "$RG" -o json