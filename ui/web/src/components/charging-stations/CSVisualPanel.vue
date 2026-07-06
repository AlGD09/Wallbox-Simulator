<template>
  <section class="cs-visual">
    <div v-if="chargingStation == null" class="cs-visual__empty">
      <strong>No charging station available</strong>
      <span>Start the simulator or add a charging station.</span>
    </div>
    <div v-else class="cs-visual__layout">
      <div class="wallbox-stage">
        <div
          class="wallbox"
          :class="[`wallbox--${ledState.kind}`, { 'wallbox--charging': isCharging }]"
        >
          <div class="wallbox__brand">{{ wallboxVendor }}</div>
          <div class="wallbox__model">{{ wallboxModel }}</div>
          <div class="wallbox__led" :aria-label="ledState.label">
            <div class="wallbox__led-core">RFID</div>
          </div>
          <div class="wallbox__socket">
            <div class="wallbox__socket-ring">
              <span />
              <span />
              <span />
              <span />
              <span />
            </div>
            <div
              :aria-label="isConnectorLocked ? 'Connector locked' : 'Connector unlocked'"
              :class="[
                'wallbox__lock',
                isConnectorLocked ? 'wallbox__lock--locked' : 'wallbox__lock--open',
                { 'wallbox__lock--pulse': lockPulse },
              ]"
            >
              <span class="wallbox__lock-shackle" />
              <span class="wallbox__lock-body" />
              <span class="wallbox__lock-label">
                {{ isConnectorLocked ? 'Locked' : 'Unlocked' }}
              </span>
            </div>
          </div>
          <div v-if="isCharging" class="wallbox__flow">
            <span />
            <span />
            <span />
          </div>
        </div>
      </div>

      <div class="cs-visual__details">
        <div class="cs-visual__header">
          <div>
            <h2>{{ wallboxName }}</h2>
            <p>
              {{ chargingStation.stationInfo.chargingStationId }}
            </p>
          </div>
          <span
            v-if="connector?.transactionRemoteStarted === true"
            class="status-badge status-badge--remote"
          >
            Remote Start
          </span>
        </div>

        <dl class="status-grid">
          <div>
            <dt>LED</dt>
            <dd>{{ ledState.label }}</dd>
          </div>
          <div>
            <dt>Connector</dt>
            <dd>{{ connectorLabel }}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>{{ connector?.status ?? EMPTY_VALUE_PLACEHOLDER }}</dd>
          </div>
          <div>
            <dt>Locked</dt>
            <dd>{{ connector?.locked === true ? 'Yes' : 'No' }}</dd>
          </div>
          <div>
            <dt>Transaction</dt>
            <dd>{{ connector?.transactionStarted === true ? 'Active' : 'No' }}</dd>
          </div>
          <div>
            <dt>Energy</dt>
            <dd>{{ energyLabel }}</dd>
          </div>
        </dl>

        <div
          v-if="connector?.transactionId != null || connector?.transactionIdTag != null"
          class="transaction-strip"
        >
          <span v-if="connector?.transactionId != null"> TX {{ connector.transactionId }} </span>
          <span v-if="connector?.transactionIdTag != null">
            ID {{ connector.transactionIdTag }}
          </span>
        </div>

        <div class="action-grid">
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
          <StateButton
            v-if="connector != null"
            :active="connector.locked === true"
            :off="() => unlockConnector()"
            off-label="Unlock Connector"
            :on="() => lockConnector()"
            on-label="Lock Connector"
          />
          <ToggleButton
            v-if="connector != null && connector.transactionStarted !== true"
            :id="startTransactionToggleId"
            :off="() => openChargingStations()"
            :on="() => openStartTransaction()"
            :shared="true"
            @clicked="$emit('need-refresh')"
          >
            Start Transaction
          </ToggleButton>
          <Button v-if="connector?.transactionStarted === true" @click="stopTransaction()">
            Stop Transaction
          </Button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useToast } from 'vue-toast-notification'

import type { ChargingStationData, ConnectorEntry, ConnectorStatus } from '@/types'

import Button from '@/components/buttons/Button.vue'
import StateButton from '@/components/buttons/StateButton.vue'
import ToggleButton from '@/components/buttons/ToggleButton.vue'
import { EMPTY_VALUE_PLACEHOLDER, ROUTE_NAMES, useExecuteAction, useUIClient } from '@/composables'
import { OCPP16AvailabilityType, OCPP16ChargePointStatus } from '@/types'

const props = defineProps<{
  chargingStation?: ChargingStationData
}>()

const $emit = defineEmits(['need-refresh'])

const router = useRouter()
const $uiClient = useUIClient()
const $toast = useToast()
const executeAction = useExecuteAction($emit)

const wallboxVendor = computed(
  (): string => props.chargingStation?.stationInfo.chargePointVendor ?? 'Charging Station'
)
const wallboxModel = computed(
  (): string => props.chargingStation?.stationInfo.chargePointModel ?? EMPTY_VALUE_PLACEHOLDER
)
const wallboxName = computed((): string => `${wallboxVendor.value} ${wallboxModel.value}`.trim())

const connectorEntries = computed((): ConnectorEntry[] => {
  if (props.chargingStation == null) {
    return []
  }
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
    .filter(entry => entry.connectorId > 0)
    .map(entry => ({
      connectorId: entry.connectorId,
      connectorStatus: entry.connectorStatus,
    }))
})

const connectorEntry = computed((): ConnectorEntry | undefined => connectorEntries.value[0])
const connector = computed((): ConnectorStatus | undefined => connectorEntry.value?.connectorStatus)
const isConnectorLocked = computed((): boolean => connector.value?.locked === true)
const lockPulse = ref(false)
const startTransactionToggleId = computed((): string => {
  if (props.chargingStation == null || connectorEntry.value == null) {
    return 'visual-start-transaction'
  }
  return `${props.chargingStation.stationInfo.hashId}-${connectorEntry.value.evseId ?? 0}-${
    connectorEntry.value.connectorId
  }-start-transaction`
})
const isWebSocketOpen = computed((): boolean => props.chargingStation?.wsState === WebSocket.OPEN)
const isStationOnline = computed(
  (): boolean => props.chargingStation?.started === true && isWebSocketOpen.value
)
const isCharging = computed(
  (): boolean =>
    isStationOnline.value &&
    connector.value?.transactionStarted === true &&
    connector.value.status !== OCPP16ChargePointStatus.FINISHING &&
    connector.value.status !== OCPP16ChargePointStatus.SUSPENDED_EV &&
    connector.value.status !== OCPP16ChargePointStatus.SUSPENDED_EVSE
)

const connectorLabel = computed((): string => {
  if (connectorEntry.value == null) {
    return EMPTY_VALUE_PLACEHOLDER
  }
  return connectorEntry.value.evseId != null
    ? `${connectorEntry.value.evseId}/${connectorEntry.value.connectorId}`
    : connectorEntry.value.connectorId.toString()
})

const energyLabel = computed((): string => {
  const energy = connector.value?.transactionStarted
    ? (connector.value.transactionEnergyActiveImportRegisterValue ??
      connector.value.energyActiveImportRegisterValue)
    : (connector.value?.energyActiveImportRegisterValue ??
      connector.value?.transactionEnergyActiveImportRegisterValue)
  if (energy == null) {
    return EMPTY_VALUE_PLACEHOLDER
  }
  return energy >= 1000 ? `${(energy / 1000).toFixed(2)} kWh` : `${energy.toFixed(0)} Wh`
})

const ledState = computed((): { kind: string; label: string } => {
  if (!isStationOnline.value) {
    return { kind: 'offline', label: 'Offline' }
  }
  if (connector.value?.status === OCPP16ChargePointStatus.FAULTED) {
    return { kind: 'faulted', label: 'Malfunction' }
  }
  if (
    connector.value?.availability === OCPP16AvailabilityType.INOPERATIVE ||
    connector.value?.status === OCPP16ChargePointStatus.UNAVAILABLE
  ) {
    return { kind: 'inactive', label: 'Inoperative' }
  }
  if (connector.value?.idTagRejected === true) {
    return { kind: 'rejected', label: 'Authorization rejected' }
  }
  if (
    connector.value?.transactionStarted === true &&
    (connector.value.status === OCPP16ChargePointStatus.SUSPENDED_EV ||
      connector.value.status === OCPP16ChargePointStatus.SUSPENDED_EVSE ||
      connector.value.status === OCPP16ChargePointStatus.FINISHING)
  ) {
    return { kind: 'paused', label: 'Charging paused or completed' }
  }
  if (connector.value?.transactionStarted === true) {
    return { kind: 'charging', label: 'Charging active' }
  }
  switch (connector.value?.status) {
    case OCPP16ChargePointStatus.AVAILABLE:
      return { kind: 'available', label: 'Ready for charging' }
    case OCPP16ChargePointStatus.PREPARING:
    case OCPP16ChargePointStatus.OCCUPIED:
      return { kind: 'connected', label: 'Vehicle connected' }
    case OCPP16ChargePointStatus.SUSPENDED_EV:
    case OCPP16ChargePointStatus.SUSPENDED_EVSE:
    case OCPP16ChargePointStatus.FINISHING:
      return { kind: 'paused', label: 'Charging paused or completed' }
    case OCPP16ChargePointStatus.CHARGING:
      return { kind: 'charging', label: 'Charging active' }
    default:
      return { kind: 'offline', label: connector.value?.status ?? 'Unknown' }
  }
})

watch(
  () => connector.value?.locked,
  (locked, previousLocked) => {
    if (locked == null || previousLocked == null || locked === previousLocked) {
      return
    }
    lockPulse.value = false
    window.setTimeout(() => {
      lockPulse.value = true
      window.setTimeout(() => {
        lockPulse.value = false
      }, 650)
    })
  }
)

const startChargingStation = (): void => {
  if (props.chargingStation == null) {
    return
  }
  executeAction(
    $uiClient.startChargingStation(props.chargingStation.stationInfo.hashId),
    'Charging station successfully started',
    'Error at starting charging station'
  )
}
const stopChargingStation = (): void => {
  if (props.chargingStation == null) {
    return
  }
  executeAction(
    $uiClient.stopChargingStation(props.chargingStation.stationInfo.hashId),
    'Charging station successfully stopped',
    'Error at stopping charging station'
  )
}
const openConnection = (): void => {
  if (props.chargingStation == null) {
    return
  }
  executeAction(
    $uiClient.openConnection(props.chargingStation.stationInfo.hashId),
    'Connection successfully opened',
    'Error at opening connection'
  )
}
const closeConnection = (): void => {
  if (props.chargingStation == null) {
    return
  }
  executeAction(
    $uiClient.closeConnection(props.chargingStation.stationInfo.hashId),
    'Connection successfully closed',
    'Error at closing connection'
  )
}
const lockConnector = (): void => {
  if (props.chargingStation == null || connectorEntry.value == null) {
    return
  }
  executeAction(
    $uiClient.lockConnector(
      props.chargingStation.stationInfo.hashId,
      connectorEntry.value.connectorId
    ),
    'Connector successfully locked',
    'Error at locking connector'
  )
}
const unlockConnector = (): void => {
  if (props.chargingStation == null || connectorEntry.value == null) {
    return
  }
  executeAction(
    $uiClient.unlockConnector(
      props.chargingStation.stationInfo.hashId,
      connectorEntry.value.connectorId
    ),
    'Connector successfully unlocked',
    'Error at unlocking connector'
  )
}
const openChargingStations = (): void => {
  router.push({ name: ROUTE_NAMES.CHARGING_STATIONS })
}
const openStartTransaction = (): void => {
  if (props.chargingStation == null || connectorEntry.value == null) {
    return
  }
  router.push({
    name: ROUTE_NAMES.START_TRANSACTION,
    params: {
      chargingStationId: props.chargingStation.stationInfo.chargingStationId,
      connectorId: connectorEntry.value.connectorId,
      hashId: props.chargingStation.stationInfo.hashId,
    },
    query: {
      ...(connectorEntry.value.evseId != null
        ? { evseId: String(connectorEntry.value.evseId) }
        : {}),
      ...(props.chargingStation.stationInfo.ocppVersion != null
        ? { ocppVersion: props.chargingStation.stationInfo.ocppVersion }
        : {}),
    },
  })
}
const stopTransaction = (): void => {
  if (props.chargingStation == null || connector.value?.transactionId == null) {
    $toast.error('No transaction to stop')
    return
  }
  executeAction(
    $uiClient.stopTransaction(props.chargingStation.stationInfo.hashId, {
      ocppVersion: props.chargingStation.stationInfo.ocppVersion,
      transactionId: connector.value.transactionId,
    }),
    'Transaction successfully stopped',
    'Error at stopping transaction'
  )
}
</script>

<style scoped>
.cs-visual {
  color: var(--color-text);
  background-color: var(--color-bg-surface);
  border: solid 0.25px var(--color-border);
  min-height: 28rem;
}

.cs-visual__empty {
  display: flex;
  min-height: 16rem;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--spacing-md);
  color: var(--color-text-muted);
  text-align: center;
}

.cs-visual__empty strong {
  color: var(--color-text-strong);
  font-size: 1.25rem;
}

.cs-visual__layout {
  display: grid;
  grid-template-columns: minmax(20rem, 0.9fr) minmax(22rem, 1.1fr);
  gap: var(--spacing-lg);
  align-items: stretch;
  padding: var(--spacing-lg);
}

.wallbox-stage {
  display: flex;
  min-height: 30rem;
  align-items: center;
  justify-content: center;
  background:
    linear-gradient(
      180deg,
      color-mix(in srgb, var(--color-bg-hover) 55%, transparent),
      transparent
    ),
    var(--color-bg);
  border: solid 0.25px var(--color-border-row);
}

.wallbox {
  position: relative;
  width: min(18rem, 80vw);
  aspect-ratio: 0.6;
  color: #f6f8fb;
  background:
    linear-gradient(145deg, rgba(255, 255, 255, 0.11), transparent 34%),
    linear-gradient(180deg, #20252a, #090b0d);
  border: 1px solid #333b43;
  border-radius: 0.5rem;
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.06),
    0 1.5rem 3rem rgba(0, 0, 0, 0.25);
}

.wallbox::after {
  position: absolute;
  right: 1.1rem;
  bottom: 1.2rem;
  left: 1.1rem;
  height: 0.2rem;
  background-color: rgba(255, 255, 255, 0.1);
  content: '';
}

.wallbox__brand {
  position: absolute;
  top: 1.2rem;
  left: 1.3rem;
  font-size: 1.4rem;
  font-weight: 700;
}

.wallbox__model {
  position: absolute;
  top: 3rem;
  left: 1.3rem;
  color: rgba(255, 255, 255, 0.64);
  font-size: var(--font-size-sm);
}

.wallbox__led {
  --led-color: #7d8790;
  position: absolute;
  top: 5.4rem;
  left: 50%;
  width: 8.75rem;
  aspect-ratio: 1;
  display: grid;
  place-items: center;
  background: conic-gradient(
    from -90deg,
    var(--led-color),
    color-mix(in srgb, var(--led-color) 45%, transparent),
    var(--led-color)
  );
  border-radius: 50%;
  box-shadow: 0 0 1.25rem color-mix(in srgb, var(--led-color) 50%, transparent);
  transform: translateX(-50%);
}

.wallbox__led::after {
  position: absolute;
  z-index: 0;
  inset: 0;
  background: conic-gradient(
    from -90deg,
    var(--led-color),
    color-mix(in srgb, var(--led-color) 15%, transparent),
    var(--led-color),
    color-mix(in srgb, var(--led-color) 35%, transparent),
    var(--led-color)
  );
  border-radius: 50%;
  content: '';
  opacity: 0;
}

.wallbox__led::before {
  position: absolute;
  z-index: 1;
  inset: 0.55rem;
  background-color: #15191d;
  border-radius: 50%;
  content: '';
}

.wallbox__led-core {
  position: relative;
  z-index: 2;
  display: grid;
  width: 4.6rem;
  aspect-ratio: 1;
  place-items: center;
  color: rgba(255, 255, 255, 0.68);
  background-color: #090b0d;
  border-radius: 50%;
  font-size: 0.78rem;
  letter-spacing: 0;
}

.wallbox__socket {
  position: absolute;
  right: 2.3rem;
  bottom: 4rem;
  width: 6.4rem;
  aspect-ratio: 1;
  display: grid;
  place-items: center;
  background-color: #0a0c0e;
  border: 0.35rem solid #31383f;
  border-radius: 50%;
}

.wallbox__socket-ring {
  position: relative;
  width: 3.6rem;
  aspect-ratio: 1;
  border: 0.25rem solid #646d76;
  border-radius: 50%;
}

.wallbox__socket-ring span {
  position: absolute;
  width: 0.45rem;
  aspect-ratio: 1;
  background-color: #646d76;
  border-radius: 50%;
}

.wallbox__socket-ring span:nth-child(1) {
  top: 0.42rem;
  left: 50%;
  transform: translateX(-50%);
}

.wallbox__socket-ring span:nth-child(2) {
  top: 1.25rem;
  left: 0.7rem;
}

.wallbox__socket-ring span:nth-child(3) {
  top: 1.25rem;
  right: 0.7rem;
}

.wallbox__socket-ring span:nth-child(4) {
  bottom: 0.56rem;
  left: 1rem;
}

.wallbox__socket-ring span:nth-child(5) {
  right: 1rem;
  bottom: 0.56rem;
}

.wallbox__lock {
  position: absolute;
  right: -1.05rem;
  bottom: -0.65rem;
  width: 2.7rem;
  height: 2.65rem;
  display: grid;
  grid-template-rows: 0.8rem 0.95rem 0.9rem;
  place-items: center;
  color: rgba(255, 255, 255, 0.78);
  filter: drop-shadow(0 0.3rem 0.55rem rgba(0, 0, 0, 0.4));
}

.wallbox__lock::before {
  position: absolute;
  inset: -0.25rem;
  border: 0.12rem solid currentcolor;
  border-radius: 50%;
  content: '';
  opacity: 0;
}

.wallbox__lock-shackle {
  width: 1rem;
  height: 0.86rem;
  align-self: end;
  border: 0.16rem solid currentcolor;
  border-bottom: 0;
  border-radius: 0.8rem 0.8rem 0 0;
}

.wallbox__lock-body {
  position: relative;
  width: 1.35rem;
  height: 0.95rem;
  background:
    radial-gradient(circle at 50% 43%, #101418 0 0.12rem, transparent 0.13rem),
    linear-gradient(currentcolor, currentcolor);
  border-radius: 0.2rem;
}

.wallbox__lock-body::after {
  position: absolute;
  top: 0.48rem;
  left: 50%;
  width: 0.12rem;
  height: 0.28rem;
  background-color: #101418;
  border-radius: 999rem;
  content: '';
  transform: translateX(-50%);
}

.wallbox__lock-label {
  color: currentcolor;
  font-size: 0.52rem;
  font-weight: 700;
  letter-spacing: 0;
}

.wallbox__lock--locked {
  color: #ff6b73;
}

.wallbox__lock--open {
  color: rgba(255, 255, 255, 0.42);
}

.wallbox__lock--open .wallbox__lock-shackle {
  border-color: currentcolor;
  transform: translateX(0.48rem) rotate(32deg);
  transform-origin: left bottom;
}

.wallbox__lock--pulse::before {
  animation: lock-pulse 0.65s ease-out;
}

.wallbox__flow {
  position: absolute;
  right: -5.25rem;
  bottom: 6.6rem;
  width: 7rem;
  height: 0.45rem;
  overflow: hidden;
  background-color: #1a222a;
  border-radius: 999rem;
}

.wallbox__flow span {
  position: absolute;
  width: 1.4rem;
  height: 100%;
  background-color: #24a8ff;
  border-radius: inherit;
  animation: flow 1.25s linear infinite;
}

.wallbox__flow span:nth-child(2) {
  animation-delay: 0.4s;
}

.wallbox__flow span:nth-child(3) {
  animation-delay: 0.8s;
}

.wallbox--available .wallbox__led,
.wallbox--connected .wallbox__led {
  --led-color: #36d46a;
}

.wallbox--charging .wallbox__led,
.wallbox--paused .wallbox__led {
  --led-color: #2296ff;
}

.wallbox--faulted .wallbox__led {
  --led-color: #ff4d57;
}

.wallbox--rejected .wallbox__led {
  --led-color: #f5a524;
}

.wallbox--inactive .wallbox__led {
  --led-color: #fff;
}

.wallbox--available .wallbox__led,
.wallbox--faulted .wallbox__led {
  animation: pulse 1.6s ease-in-out infinite;
}

.wallbox--charging .wallbox__led {
  background: color-mix(in srgb, var(--led-color) 40%, #15191d);
}

.wallbox--charging .wallbox__led::after {
  animation: spin 2s linear infinite;
  opacity: 1;
}

.wallbox--offline {
  opacity: 0.7;
}

.cs-visual__details {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: var(--spacing-lg);
  justify-content: center;
}

.cs-visual__header {
  display: flex;
  min-width: 0;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--spacing-lg);
}

.cs-visual__header h2 {
  margin: 0;
  color: var(--color-text-strong);
  font-size: 1.35rem;
}

.cs-visual__header p {
  margin: var(--spacing-sm) 0 0;
  color: var(--color-text-muted);
}

.status-badge {
  flex: none;
  padding: 0.35rem 0.55rem;
  color: #001f33;
  background-color: #8bd3ff;
  border: 1px solid #2296ff;
  border-radius: 0.35rem;
  font-size: var(--font-size-sm);
  font-weight: 700;
}

.status-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  margin: 0;
  border: solid 0.25px var(--color-border-row);
}

.status-grid > div {
  min-width: 0;
  padding: var(--spacing-md);
  border: solid 0.25px var(--color-border-row);
}

.status-grid dt {
  color: var(--color-text-muted);
  font-size: 0.78rem;
}

.status-grid dd {
  margin: var(--spacing-sm) 0 0;
  color: var(--color-text-strong);
  overflow-wrap: anywhere;
}

.transaction-strip {
  display: flex;
  flex-wrap: wrap;
  gap: var(--spacing-md);
  color: var(--color-text-strong);
}

.transaction-strip span {
  padding: var(--spacing-md);
  background-color: var(--color-bg-hover);
  border: solid 0.25px var(--color-border-row);
}

.action-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--spacing-sm);
}

.action-grid :deep(.button) {
  min-height: 2.6rem;
  width: 100%;
}

@keyframes pulse {
  0%,
  100% {
    filter: brightness(0.72);
  }

  50% {
    filter: brightness(1.35);
  }
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes flow {
  from {
    left: -1.5rem;
  }

  to {
    left: 7rem;
  }
}

@keyframes lock-pulse {
  0% {
    opacity: 0.9;
    transform: scale(0.72);
  }

  100% {
    opacity: 0;
    transform: scale(1.45);
  }
}

@media (max-width: 900px) {
  .cs-visual__layout {
    grid-template-columns: 1fr;
  }

  .wallbox-stage {
    min-height: 26rem;
  }

  .wallbox__flow {
    right: 50%;
    bottom: 2.8rem;
    transform: translateX(50%);
  }
}

@media (max-width: 560px) {
  .cs-visual__layout,
  .cs-visual__details {
    gap: var(--spacing-md);
  }

  .status-grid,
  .action-grid {
    grid-template-columns: 1fr;
  }

  .cs-visual__header {
    flex-direction: column;
  }
}
</style>
