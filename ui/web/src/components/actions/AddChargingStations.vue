<template>
  <div class="action-header">
    <button
      aria-label="Close Add Charging Stations"
      class="action-header__close"
      title="Close"
      type="button"
      @click="closeAddChargingStations()"
    >
      ←
    </button>
    <h1 class="action">Add Charging Stations</h1>
  </div>
  <p>Wallbox type:</p>
  <select :key="state.renderTemplates" v-model="state.template">
    <option disabled value="">Please select a wallbox type</option>
    <option
      v-for="wallboxType in availableWallboxTypes"
      v-show="availableWallboxTypes.length > 0"
      :key="wallboxType.template"
      :value="wallboxType.template"
    >
      {{ wallboxType.label }}
    </option>
  </select>
  <p>Number of stations:</p>
  <input
    id="number-of-stations"
    v-model="state.numberOfStations"
    class="number-of-stations"
    max="100"
    min="1"
    name="number-of-stations"
    placeholder="number of stations"
    type="number"
  />
  <p>Wallbox location:</p>
  <div class="location-grid">
    <label class="location-field" for="location-name">
      Name
      <input id="location-name" v-model="state.location.name" placeholder="Nordpark Depot" />
    </label>
    <label class="location-field" for="location-street">
      Street
      <input id="location-street" v-model="state.location.street" placeholder="Lindenweg" />
    </label>
    <label class="location-field" for="location-house-number">
      House number
      <input id="location-house-number" v-model="state.location.houseNumber" placeholder="14" />
    </label>
    <label class="location-field" for="location-postal-code">
      Postal code
      <input id="location-postal-code" v-model="state.location.postalCode" placeholder="30159" />
    </label>
    <label class="location-field" for="location-city">
      City
      <input id="location-city" v-model="state.location.city" placeholder="Hannover" />
    </label>
    <label class="location-field" for="location-country">
      Country
      <input id="location-country" v-model="state.location.country" placeholder="DEU" />
    </label>
    <label class="location-field" for="location-latitude">
      Latitude
      <input id="location-latitude" v-model="state.location.latitude" placeholder="52.3759" />
    </label>
    <label class="location-field" for="location-longitude">
      Longitude
      <input id="location-longitude" v-model="state.location.longitude" placeholder="9.7320" />
    </label>
  </div>
  <br />
  <Button id="action-button" :disabled="state.submitting" @click="addChargingStations()">
    {{ state.submitting ? 'Adding Charging Stations…' : 'Add Charging Stations' }}
  </Button>
  <p v-if="state.errorMessage != null" class="action-message action-message--error" role="alert">
    {{ state.errorMessage }}
  </p>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useToast } from 'vue-toast-notification'

import type { UUIDv4 } from '@/types'
import type { JsonObject } from '@/types/JsonType'

import Button from '@/components/buttons/Button.vue'
import {
  randomUUID,
  resetToggleButtonState,
  ROUTE_NAMES,
  useTemplates,
  useUIClient,
} from '@/composables'

interface LocationFormState {
  city: string
  country: string
  houseNumber: string
  latitude: string
  longitude: string
  name: string
  postalCode: string
  street: string
}

const state = ref<{
  errorMessage?: string
  location: LocationFormState
  numberOfStations: number
  renderTemplates: UUIDv4
  submitting: boolean
  template: string
}>({
  errorMessage: undefined,
  location: {
    city: '',
    country: '',
    houseNumber: '',
    latitude: '',
    longitude: '',
    name: '',
    postalCode: '',
    street: '',
  },
  numberOfStations: 1,
  renderTemplates: randomUUID(),
  submitting: false,
  template: '',
})

const $uiClient = useUIClient()
const $templates = useTemplates()
const $router = useRouter()
const $toast = useToast()

const WALLBOX_TYPES = [
  {
    label: 'ABL eM4 Single',
    template: 'abl-em4-additional',
  },
  {
    label: 'ABB Terra 53',
    template: 'abb.station-template',
  },
  {
    label: 'ChargeX Aqueduct 1.0',
    template: 'chargex.station-template',
  },
  {
    label: 'KEBA KC-P30',
    template: 'keba.station-template',
  },
  {
    label: 'Schneider Electric MONOBLOCK',
    template: 'schneider.station-template',
  },
  {
    label: 'Siemens SIEMENSXX213',
    template: 'siemens.station-template',
  },
] as const

const COUNTRY_ALPHA2_TO_ALPHA3 = new Map<string, string>([
  ['AT', 'AUT'],
  ['BE', 'BEL'],
  ['CH', 'CHE'],
  ['DE', 'DEU'],
  ['ES', 'ESP'],
  ['FR', 'FRA'],
  ['GB', 'GBR'],
  ['IT', 'ITA'],
  ['LU', 'LUX'],
  ['NL', 'NLD'],
  ['PL', 'POL'],
])

const availableWallboxTypes = computed(() =>
  WALLBOX_TYPES.filter(wallboxType => $templates.value.includes(wallboxType.template))
)

const getAddErrorMessage = (error: unknown): string => {
  if (
    typeof error === 'object' &&
    error != null &&
    'errorMessage' in error &&
    typeof error.errorMessage === 'string'
  ) {
    return error.errorMessage
  }
  if (
    error instanceof Error &&
    [
      'Latitude and longitude must be provided together',
      'Latitude must be a number between -90 and 90',
      'Longitude must be a number between -180 and 180',
      'Country must be a two- or three-letter ISO code, for example DE or DEU',
    ].includes(error.message)
  ) {
    return error.message
  }
  return 'Error at adding charging stations'
}

const getTrimmedLocationValue = (value: string): string | undefined => {
  const trimmedValue = value.trim()
  return trimmedValue.length > 0 ? trimmedValue : undefined
}

const getCountryAlpha3 = (country: string): string => {
  const normalizedCountry = country.trim().toUpperCase()
  if (/^[A-Z]{3}$/.test(normalizedCountry)) {
    return normalizedCountry
  }
  const alpha3Country = COUNTRY_ALPHA2_TO_ALPHA3.get(normalizedCountry)
  if (alpha3Country == null) {
    throw new Error('Country must be a two- or three-letter ISO code, for example DE or DEU')
  }
  return alpha3Country
}

const getCoordinate = (value: string, field: 'Latitude' | 'Longitude'): number | undefined => {
  const trimmedValue = getTrimmedLocationValue(value)
  if (trimmedValue == null) {
    return undefined
  }
  const coordinate = Number.parseFloat(trimmedValue.replace(',', '.'))
  const minimum = field === 'Latitude' ? -90 : -180
  const maximum = field === 'Latitude' ? 90 : 180
  if (!Number.isFinite(coordinate) || coordinate < minimum || coordinate > maximum) {
    throw new Error(`${field} must be a number between ${minimum.toString()} and ${maximum.toString()}`)
  }
  return coordinate
}

const getCpoLocation = (): JsonObject | undefined => {
  const latitude = getCoordinate(state.value.location.latitude, 'Latitude')
  const longitude = getCoordinate(state.value.location.longitude, 'Longitude')
  if ((latitude == null) !== (longitude == null)) {
    throw new Error('Latitude and longitude must be provided together')
  }
  const country = getTrimmedLocationValue(state.value.location.country)
  const cpoLocation: JsonObject = {
    ...(getTrimmedLocationValue(state.value.location.name) != null && {
      name: getTrimmedLocationValue(state.value.location.name),
    }),
    ...(getTrimmedLocationValue(state.value.location.street) != null && {
      street: getTrimmedLocationValue(state.value.location.street),
    }),
    ...(getTrimmedLocationValue(state.value.location.houseNumber) != null && {
      houseNumber: getTrimmedLocationValue(state.value.location.houseNumber),
    }),
    ...(getTrimmedLocationValue(state.value.location.postalCode) != null && {
      postalCode: getTrimmedLocationValue(state.value.location.postalCode),
    }),
    ...(getTrimmedLocationValue(state.value.location.city) != null && {
      city: getTrimmedLocationValue(state.value.location.city),
    }),
    ...(country != null && { country: getCountryAlpha3(country) }),
    ...(latitude != null && { latitude }),
    ...(longitude != null && { longitude }),
  }
  if (Object.keys(cpoLocation).length === 0) {
    return undefined
  }
  return cpoLocation
}

const addChargingStations = async (): Promise<void> => {
  if (state.value.template.length === 0) {
    state.value.errorMessage = 'Please select a wallbox type'
    return
  }
  state.value.submitting = true
  state.value.errorMessage = undefined
  try {
    const cpoLocation = getCpoLocation()
    if (cpoLocation != null) {
      await $uiClient.addChargingStations(
        state.value.template,
        state.value.numberOfStations,
        undefined,
        cpoLocation
      )
    } else {
      await $uiClient.addChargingStations(state.value.template, state.value.numberOfStations)
    }
    $toast.success('Charging stations successfully added')
    await $router.push({ name: ROUTE_NAMES.CHARGING_STATIONS })
  } catch (error) {
    state.value.errorMessage = getAddErrorMessage(error)
    $toast.error(state.value.errorMessage)
    console.error('Error at adding charging stations:', error)
  } finally {
    state.value.submitting = false
    resetToggleButtonState('add-charging-stations', true)
  }
}

const closeAddChargingStations = async (): Promise<void> => {
  resetToggleButtonState('add-charging-stations', true)
  await $router.push({ name: ROUTE_NAMES.CHARGING_STATIONS })
}

watch($templates, () => {
  state.value.renderTemplates = randomUUID()
})
</script>

<style scoped>
.action {
  min-width: max-content;
  margin: 0;
  color: var(--color-text-strong);
  background-color: var(--color-bg-caption);
  padding: var(--spacing-lg);
}

.action-header {
  display: inline-flex;
  align-items: stretch;
}

.action-header__close {
  min-width: 2.75rem;
  padding: 0 var(--spacing-md);
  color: var(--color-text-strong);
  background-color: var(--color-bg-caption);
  border: 1px solid var(--color-border-row);
  cursor: pointer;
  font: inherit;
  font-size: 1.25rem;
}

.action-header__close:hover {
  background-color: var(--color-bg-active);
}

.number-of-stations {
  width: auto;
  max-width: 6rem;
  text-align: center;
}

.location-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(10rem, 16rem));
  gap: var(--spacing-sm);
}

.location-field {
  display: grid;
  gap: var(--spacing-xs);
}

.location-field input {
  min-width: 0;
  font: inherit;
}

.action-message {
  margin: var(--spacing-md) auto 0;
  padding: var(--spacing-md);
  border-radius: 0.25rem;
}

.action-message--error {
  max-width: 48rem;
  color: #ffb4b8;
  background-color: color-mix(in srgb, #ff4d57 18%, transparent);
  border: 1px solid #ff4d57;
}
</style>
