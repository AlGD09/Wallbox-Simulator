<template>
  <div class="cs-table__wrapper">
    <table class="cs-table">
      <caption class="cs-table__caption">
        Charging Stations
      </caption>
      <colgroup>
        <col class="cs-table__col--station">
        <col class="cs-table__col--connection">
        <col class="cs-table__col--supervision">
        <col class="cs-table__col--device">
        <col class="cs-table__col--actions">
        <col class="cs-table__col--connectors">
      </colgroup>
      <thead class="cs-table__head">
        <tr class="cs-table__row">
          <th
            class="cs-table__column"
            scope="col"
          >
            Station
          </th>
          <th
            class="cs-table__column"
            scope="col"
          >
            Connection
          </th>
          <th
            class="cs-table__column"
            scope="col"
          >
            Supervision
          </th>
          <th
            class="cs-table__column"
            scope="col"
          >
            Device
          </th>
          <th
            class="cs-table__column"
            scope="col"
          >
            Actions
          </th>
          <th
            class="cs-table__connectors-column"
            scope="col"
          >
            Connector(s)
          </th>
        </tr>
      </thead>
      <tbody class="cs-table__body">
        <CSData
          v-for="chargingStation in chargingStations"
          :key="chargingStation.stationInfo.hashId"
          :charging-station="chargingStation"
          @need-refresh="$emit('need-refresh')"
        />
      </tbody>
    </table>
  </div>
</template>

<script setup lang="ts">
import type { ChargingStationData } from '@/types'

import CSData from '@/components/charging-stations/CSData.vue'

defineProps<{
  chargingStations: ChargingStationData[]
}>()

const $emit = defineEmits(['need-refresh'])
</script>

<style scoped>
.cs-table__wrapper {
  max-width: 100%;
  overflow-x: auto;
  border: solid 0.25px var(--color-border);
  border-radius: 0.35rem;
  scrollbar-gutter: stable;
}

.cs-table {
  width: 100%;
  min-width: 84rem;
  table-layout: fixed;
  background-color: var(--color-bg-surface);
  border-collapse: collapse;
  empty-cells: show;
}

.cs-table__caption {
  color: var(--color-text-strong);
  background-color: var(--color-bg-caption);
  font-size: clamp(1.15rem, 2vw, 1.5rem);
  font-weight: bold;
  padding: 0.65rem 1rem;
}

.cs-table__head .cs-table__row {
  background-color: var(--color-bg-header);
}

.cs-table__head {
  position: sticky;
  z-index: 4;
  top: 0;
}

:deep(.cs-table__row) {
  border: solid 0.25px var(--color-border-row);
}

:deep(.cs-table__row:nth-of-type(even)) {
  background-color: var(--color-bg-hover);
}

:deep(.cs-table__column) {
  padding: 0.75rem;
  text-align: left;
  vertical-align: middle;
  overflow-wrap: normal;
  word-break: normal;
}

.cs-table__col--station {
  width: 11%;
}

.cs-table__col--connection {
  width: 13%;
}

.cs-table__col--supervision {
  width: 15%;
}

.cs-table__col--device {
  width: 11%;
}

.cs-table__col--actions {
  width: 12%;
}

.cs-table__col--connectors {
  width: 38%;
}

:deep(.cs-table__connectors-column) {
  vertical-align: top;
  padding: 0;
}

@media (max-width: 900px) {
  .cs-table {
    min-width: 76rem;
  }

  :deep(.cs-table__column) {
    padding: 0.6rem;
  }
}
</style>
