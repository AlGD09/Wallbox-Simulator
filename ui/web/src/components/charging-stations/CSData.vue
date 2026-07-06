<template>
  <tr class="cs-table__row">
    <td class="cs-table__column cs-table__column--station">
      <strong class="station-name">
        {{ chargingStation.stationInfo.chargingStationId }}
      </strong>
      <span class="station-meta">
        {{ chargingStation.stationInfo.templateName }}
      </span>
    </td>
    <td class="cs-table__column cs-table__column--connection">
      <dl class="station-facts">
        <div>
          <dt>Simulator</dt>
          <dd data-testid="started-state">
            {{ chargingStation.started === true ? 'Running' : 'Stopped' }}
          </dd>
        </div>
        <div>
          <dt>WebSocket</dt>
          <dd data-testid="websocket-state">
            {{ getWebSocketStateName(chargingStation.wsState) }}
          </dd>
        </div>
        <div>
          <dt>Registration</dt>
          <dd data-testid="registration-state">
            {{ chargingStation.bootNotificationResponse?.status ?? EMPTY_VALUE_PLACEHOLDER }}
          </dd>
        </div>
        <div>
          <dt>OCPP</dt>
          <dd>{{ chargingStation.stationInfo.ocppVersion ?? EMPTY_VALUE_PLACEHOLDER }}</dd>
        </div>
      </dl>
    </td>
    <td class="cs-table__column cs-table__column--supervision">
      <span class="supervision-url" :title="chargingStation.supervisionUrl">
        {{ getSupervisionUrl() }}
      </span>
    </td>
    <td class="cs-table__column cs-table__column--device">
      <strong class="device-name">
        {{ chargingStation.stationInfo.chargePointVendor }}
        {{ chargingStation.stationInfo.chargePointModel }}
      </strong>
      <span class="station-meta" data-testid="firmware-version">
        Firmware {{ chargingStation.stationInfo.firmwareVersion ?? EMPTY_VALUE_PLACEHOLDER }}
      </span>
    </td>
    <td class="cs-table__column cs-table__column--actions">
      <div class="station-actions">
        <StateButton
          :active="chargingStation.started === true"
          :off="() => stopChargingStation()"
          off-label="Stop Charging Station"
          :on="() => startChargingStation()"
          on-label="Start Charging Station"
        />
        <StateButton
          :active="isWebSocketOpen"
          :off="() => closeConnection()"
          off-label="Close Connection"
          :on="() => openConnection()"
          on-label="Open Connection"
        />
        <ToggleButton
          :id="`${chargingStation.stationInfo.hashId}-set-supervision-url`"
          :off="
            () => {
              $router.push({ name: ROUTE_NAMES.CHARGING_STATIONS })
            }
          "
          :on="
            () => {
              $router.push({
                name: ROUTE_NAMES.SET_SUPERVISION_URL,
                params: {
                  hashId: chargingStation.stationInfo.hashId,
                  chargingStationId: chargingStation.stationInfo.chargingStationId,
                },
              })
            }
          "
          :shared="true"
          @clicked="$emit('need-refresh')"
        >
          Set Supervision URL
        </ToggleButton>
        <Button @click="deleteChargingStation()">
          Delete Charging Station
        </Button>
      </div>
    </td>
    <td class="cs-table__connectors-column">
      <table class="connectors-table">
        <colgroup>
          <col class="connectors-table__col--identifier">
          <col class="connectors-table__col--status">
          <col class="connectors-table__col--locked">
          <col class="connectors-table__col--transaction">
          <col class="connectors-table__col--atg">
          <col class="connectors-table__col--actions">
        </colgroup>
        <thead class="connectors-table__head">
          <tr class="connectors-table__row">
            <th
              class="connectors-table__column"
              scope="col"
            >
              Identifier
            </th>
            <th
              class="connectors-table__column"
              scope="col"
            >
              Status
            </th>
            <th
              class="connectors-table__column"
              scope="col"
            >
              Locked
            </th>
            <th
              class="connectors-table__column"
              scope="col"
            >
              Transaction
            </th>
            <th
              class="connectors-table__column"
              scope="col"
            >
              <span title="Automatic transaction generator">ATG</span>
            </th>
            <th
              class="connectors-table__column"
              scope="col"
            >
              Actions
            </th>
          </tr>
        </thead>
        <tbody class="connectors-table__body">
          <CSConnector
            v-for="entry in getConnectorEntries()"
            :key="entry.evseId != null ? `${entry.evseId}-${entry.connectorId}` : entry.connectorId"
            :atg-status="getATGStatus(entry.connectorId)"
            :charging-station-id="chargingStation.stationInfo.chargingStationId"
            :connector="entry.connectorStatus"
            :connector-id="entry.connectorId"
            :evse-id="entry.evseId"
            :hash-id="chargingStation.stationInfo.hashId"
            :ocpp-version="chargingStation.stationInfo.ocppVersion"
            @need-refresh="$emit('need-refresh')"
          />
        </tbody>
      </table>
    </td>
  </tr>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useToast } from 'vue-toast-notification'

import type { ChargingStationData, ConnectorEntry, Status } from '@/types'

import Button from '@/components/buttons/Button.vue'
import StateButton from '@/components/buttons/StateButton.vue'
import ToggleButton from '@/components/buttons/ToggleButton.vue'
import CSConnector from '@/components/charging-stations/CSConnector.vue'
import {
  deleteLocalStorageByKeyPattern,
  EMPTY_VALUE_PLACEHOLDER,
  getWebSocketStateName,
  ROUTE_NAMES,
  useExecuteAction,
  useUIClient,
} from '@/composables'

const props = defineProps<{
  chargingStation: ChargingStationData
}>()

const $emit = defineEmits(['need-refresh'])

const isWebSocketOpen = computed(() => props.chargingStation.wsState === WebSocket.OPEN)

const getConnectorEntries = (): ConnectorEntry[] => {
  if (Array.isArray(props.chargingStation.evses) && props.chargingStation.evses.length > 0) {
    const entries: ConnectorEntry[] = []
    for (const evse of props.chargingStation.evses) {
      if (evse.evseId > 0) {
        for (const entry of evse.evseStatus.connectors) {
          if (entry.connectorId > 0) {
            entries.push({
              connectorId: entry.connectorId,
              connectorStatus: entry.connectorStatus,
              evseId: evse.evseId,
            })
          }
        }
      }
    }
    return entries
  }
  return (props.chargingStation.connectors ?? [])
    .filter(c => c.connectorId > 0)
    .map(entry => ({
      connectorId: entry.connectorId,
      connectorStatus: entry.connectorStatus,
    }))
}
const getATGStatus = (connectorId: number): Status | undefined => {
  return props.chargingStation.automaticTransactionGenerator?.automaticTransactionGeneratorStatuses?.find(
    entry => entry.connectorId === connectorId
  )?.status
}
const getSupervisionUrl = (): string => {
  const supervisionUrl = new URL(props.chargingStation.supervisionUrl)
  return `${supervisionUrl.protocol}//${supervisionUrl.host.split('.').join('.\u200b')}`
}

const $uiClient = useUIClient()

const $toast = useToast()

const executeAction = useExecuteAction($emit)

const startChargingStation = (): void => {
  executeAction(
    $uiClient.startChargingStation(props.chargingStation.stationInfo.hashId),
    'Charging station successfully started',
    'Error at starting charging station'
  )
}
const stopChargingStation = (): void => {
  executeAction(
    $uiClient.stopChargingStation(props.chargingStation.stationInfo.hashId),
    'Charging station successfully stopped',
    'Error at stopping charging station'
  )
}
const openConnection = (): void => {
  executeAction(
    $uiClient.openConnection(props.chargingStation.stationInfo.hashId),
    'Connection successfully opened',
    'Error at opening connection'
  )
}
const closeConnection = (): void => {
  executeAction(
    $uiClient.closeConnection(props.chargingStation.stationInfo.hashId),
    'Connection successfully closed',
    'Error at closing connection'
  )
}
const deleteChargingStation = (): void => {
  $uiClient
    .deleteChargingStation(props.chargingStation.stationInfo.hashId)
    .then(() => {
      deleteLocalStorageByKeyPattern(props.chargingStation.stationInfo.hashId)
      $emit('need-refresh')
      return $toast.success('Charging station successfully deleted')
    })
    .catch((error: Error) => {
      $toast.error('Error at deleting charging station')
      console.error('Error at deleting charging station:', error)
    })
}
</script>

<style scoped>
.connectors-table {
  width: 100%;
  table-layout: fixed;
  background-color: var(--color-bg-surface);
  border-collapse: collapse;
  empty-cells: show;
}

.connectors-table__head .connectors-table__row {
  background-color: var(--color-bg-header);
}

:deep(.connectors-table__row) {
  border: solid 0.25px var(--color-border-row);
}

:deep(.connectors-table__row:nth-of-type(even)) {
  background-color: var(--color-bg-hover);
}

:deep(.connectors-table__column) {
  padding: 0.65rem 0.4rem;
  text-align: left;
  vertical-align: middle;
  overflow-wrap: normal;
  word-break: normal;
}

.connectors-table__col--identifier {
  width: 13%;
}

.connectors-table__col--status {
  width: 17%;
}

.connectors-table__col--locked {
  width: 12%;
}

.connectors-table__col--transaction {
  width: 17%;
}

.connectors-table__col--atg {
  width: 10%;
}

.connectors-table__col--actions {
  width: 31%;
}

.station-name,
.device-name {
  display: block;
  color: var(--color-text-strong);
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.station-meta {
  display: block;
  margin-top: 0.35rem;
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
  overflow-wrap: anywhere;
}

.station-facts {
  display: grid;
  gap: 0.35rem;
  margin: 0;
}

.station-facts > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
}

.station-facts dt {
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}

.station-facts dd {
  margin: 0;
  color: var(--color-text-strong);
  font-weight: 600;
  text-align: right;
}

.supervision-url {
  display: block;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.station-actions {
  display: grid;
  gap: 0.35rem;
}

.station-actions :deep(.button) {
  min-height: 2.35rem;
  padding: 0.35rem 0.5rem;
  line-height: 1.15;
  overflow-wrap: normal;
  word-break: normal;
}
</style>
