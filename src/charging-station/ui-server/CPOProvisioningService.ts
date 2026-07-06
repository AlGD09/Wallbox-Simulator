// cspell:ignore beenergised ELEKEY ENERGISED
import { env } from 'node:process'

import { logger } from '../../utils/index.js'

const DEFAULT_CPO_API_URL = 'https://elekey.beenergised.cloud/api/cpoapi/v1'
const DEFAULT_CPO_TOKEN_URL =
  'https://beenergised-jwtapis.auth.eu-central-1.amazoncognito.com/token'
const ELEKEY_COMPANY_UUID = '0398f7e2-cca7-4606-8799-f8146da8c214'
const REQUEST_TIMEOUT_MS = 30_000

export class CPOChargeBoxIdentityConflictError extends Error {}

interface CPOChargingStationInput {
  chargeBoxIdentity: string
  label: string
  location?: Record<string, unknown>
  modelId?: number
}

interface CPOAddressAttributes {
  addressLine1?: string
  addressLine2?: string
  city?: string
  countryAlpha3?: string
  zip?: string
}

interface CPOGeoLocation {
  latitude: number
  longitude: number
}

interface CPOChargingStationCatalog {
  chargingStationUuids: Map<string, string>
  identities: Set<string>
  modelId: number
  modelCandidates: CPOModelCandidate[]
  resourcesByIdentity: Map<string, CPOChargingStationResource>
}

interface TokenCacheEntry {
  accessToken: string
  expiresAt: number
}

interface CPOChargingStationResource {
  attributes?: Record<string, unknown>
  id?: unknown
  relationships?: Record<string, unknown>
}

interface CPOChargingStationListResponse {
  data?: CPOChargingStationResource[]
  links?: {
    next?: unknown
  }
}

interface CPOModelCandidate {
  id: number
  searchableText: string
  source: string
}

export interface CPOModelResolutionInput {
  modelIdEnvironmentVariable?: string
  modelReferenceIdentityEnvironmentVariable?: string
  modelReferenceIdentities?: string[]
  modelSearchTermGroups?: string[][]
  label: string
}

export interface CPOChargingStationModelInput {
  manufacturer: string
  model?: string
}

interface CPOConnectorTypeResource {
  attributes?: {
    label?: unknown
    socket?: unknown
  }
  id?: unknown
  type?: unknown
  uuid?: unknown
}

let tokenCache: TokenCacheEntry | undefined

const getEnvironmentValue = (name: string, fallback: string): string => {
  const value = env[name]?.trim()
  return value != null && value.length > 0 ? value : fallback
}

const toPositiveInteger = (value: unknown): number | undefined => {
  const numberValue = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return typeof numberValue === 'number' && Number.isSafeInteger(numberValue) && numberValue > 0
    ? numberValue
    : undefined
}

const getNestedId = (value: unknown): number | undefined => {
  if (value == null || typeof value !== 'object') {
    return undefined
  }
  const objectValue = value as Record<string, unknown>
  return (
    toPositiveInteger(objectValue.id) ??
    (objectValue.data != null ? getNestedId(objectValue.data) : undefined)
  )
}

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

const getStringProperty = (objectValue: Record<string, unknown>, key: string): string | undefined => {
  const value = objectValue[key]
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

const getNumberProperty = (objectValue: Record<string, unknown>, key: string): number | undefined => {
  const value = objectValue[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

const getCountryAlpha3 = (country: string | undefined): string | undefined => {
  if (country == null) {
    return undefined
  }
  const normalizedCountry = country.trim().toUpperCase()
  if (/^[A-Z]{3}$/.test(normalizedCountry)) {
    return normalizedCountry
  }
  return COUNTRY_ALPHA2_TO_ALPHA3.get(normalizedCountry)
}

const getCPOAddressAttributes = (
  location: Record<string, unknown> | undefined
): CPOAddressAttributes | undefined => {
  if (location == null) {
    return undefined
  }
  const street = getStringProperty(location, 'street')
  const houseNumber = getStringProperty(location, 'houseNumber')
  const address: CPOAddressAttributes = {
    ...(street != null || houseNumber != null
      ? { addressLine1: [street, houseNumber].filter(Boolean).join(' ') }
      : {}),
    ...(getStringProperty(location, 'name') != null && {
      addressLine2: getStringProperty(location, 'name'),
    }),
    ...(getStringProperty(location, 'postalCode') != null && {
      zip: getStringProperty(location, 'postalCode'),
    }),
    ...(getStringProperty(location, 'city') != null && { city: getStringProperty(location, 'city') }),
    ...(getCountryAlpha3(getStringProperty(location, 'country')) != null && {
      countryAlpha3: getCountryAlpha3(getStringProperty(location, 'country')),
    }),
  }
  return Object.keys(address).length > 0 ? address : undefined
}

const getCPOGeoLocation = (
  location: Record<string, unknown> | undefined
): CPOGeoLocation | undefined => {
  if (location == null) {
    return undefined
  }
  const latitude = getNumberProperty(location, 'latitude')
  const longitude = getNumberProperty(location, 'longitude')
  return latitude != null && longitude != null ? { latitude, longitude } : undefined
}

const getModelId = (resource: CPOChargingStationResource): number | undefined => {
  const attributes = resource.attributes ?? {}
  const relationships = resource.relationships ?? {}
  return (
    toPositiveInteger(attributes.modelId) ??
    toPositiveInteger(attributes.model_id) ??
    toPositiveInteger(attributes.chargingStationModelId) ??
    toPositiveInteger(attributes.model) ??
    toPositiveInteger(attributes.chargingStationModel) ??
    getNestedId(attributes.model) ??
    getNestedId(attributes.chargingStationModel) ??
    getNestedId(relationships.model) ??
    getNestedId(relationships.chargingStationModel)
  )
}

const collectStringValues = (value: unknown, values: string[], depth = 0): void => {
  if (depth > 4 || value == null) {
    return
  }
  if (typeof value === 'string') {
    values.push(value)
    return
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    values.push(String(value))
    return
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      collectStringValues(entry, values, depth + 1)
    }
    return
  }
  if (typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      values.push(key)
      collectStringValues(entry, values, depth + 1)
    }
  }
}

const normalizeSearchText = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const getResourceSearchableText = (resource: CPOChargingStationResource): string => {
  const values: string[] = []
  collectStringValues(resource.id, values)
  collectStringValues(resource.attributes, values)
  collectStringValues(resource.relationships, values)
  return normalizeSearchText(values.join(' '))
}

const getModelCandidate = (
  resource: CPOChargingStationResource,
  source: string
): CPOModelCandidate | undefined => {
  const modelId = getModelId(resource) ?? toPositiveInteger(resource.id)
  if (modelId == null) {
    return undefined
  }
  const searchableText = getResourceSearchableText(resource)
  return searchableText.length > 0 ? { id: modelId, searchableText, source } : undefined
}

const getModelCandidateScore = (
  candidate: CPOModelCandidate,
  modelSearchTermGroups: string[][]
): number => {
  let bestScore = 0
  for (const searchTermGroup of modelSearchTermGroups) {
    const searchTerms = searchTermGroup.map(normalizeSearchText).filter(term => term.length > 0)
    if (searchTerms.length === 0) {
      continue
    }
    const matchedTerms = searchTerms.filter(term => candidate.searchableText.includes(term))
    if (matchedTerms.length === searchTerms.length) {
      bestScore = Math.max(
        bestScore,
        1000 + matchedTerms.reduce((score, term) => score + term.length, 0)
      )
    } else if (matchedTerms.length > 0) {
      bestScore = Math.max(
        bestScore,
        matchedTerms.reduce((score, term) => score + term.length, 0)
      )
    }
  }
  return bestScore
}

const getBestModelCandidate = (
  modelCandidates: CPOModelCandidate[],
  modelSearchTermGroups: string[][]
): CPOModelCandidate | undefined =>
  modelCandidates
    .map(candidate => ({ candidate, score: getModelCandidateScore(candidate, modelSearchTermGroups) }))
    .filter(entry => entry.score > 0)
    .sort((left, right) => right.score - left.score || left.candidate.id - right.candidate.id)[0]
    ?.candidate

const responseError = async (response: Response, operation: string): Promise<Error> => {
  const body = (await response.text()).slice(0, 1000)
  return new Error(
    `${operation} failed (${response.status.toString()})${body.length > 0 ? `: ${body}` : ''}`
  )
}

const getCreatedResourceId = async (response: Response, operation: string): Promise<string> => {
  const responseBody = (await response.json()) as
    | { data?: { id?: unknown }; id?: unknown }
    | undefined
  const id = responseBody?.data?.id ?? responseBody?.id
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error(`${operation} response does not contain a resource ID`)
  }
  return id
}

const getAccessToken = async (forceRefresh = false): Promise<string> => {
  if (!forceRefresh && tokenCache != null && tokenCache.expiresAt > Date.now() + 60_000) {
    return tokenCache.accessToken
  }

  const clientId = env.BE_CPO_CLIENT_ID?.trim()
  const clientSecret = env.BE_CPO_CLIENT_SECRET?.trim()
  if (
    clientId == null ||
    clientId.length === 0 ||
    clientSecret == null ||
    clientSecret.length === 0
  ) {
    throw new Error(
      'CPO provisioning is not configured: BE_CPO_CLIENT_ID and BE_CPO_CLIENT_SECRET are required'
    )
  }

  const response = await fetch(getEnvironmentValue('BE_CPO_TOKEN_URL', DEFAULT_CPO_TOKEN_URL), {
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'client_credentials',
    }),
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    method: 'POST',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw await responseError(response, 'CPO token request')
  }

  const tokenResponse = (await response.json()) as {
    access_token?: unknown
    expires_in?: unknown
  }
  if (typeof tokenResponse.access_token !== 'string' || tokenResponse.access_token.length === 0) {
    throw new Error('CPO token response does not contain an access_token')
  }
  const expiresIn =
    typeof tokenResponse.expires_in === 'number' && tokenResponse.expires_in > 0
      ? tokenResponse.expires_in
      : 3600
  tokenCache = {
    accessToken: tokenResponse.access_token,
    expiresAt: Date.now() + expiresIn * 1000,
  }
  return tokenCache.accessToken
}

const fetchCPO = async (url: string, init?: RequestInit): Promise<Response> => {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...init?.headers,
        Authorization: `Bearer ${await getAccessToken(attempt > 0)}`,
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (response.status !== 401 || attempt > 0) {
      return response
    }
    tokenCache = undefined
  }
  throw new Error('CPO request failed after token refresh')
}

const getCPOModelCandidates = async (apiUrl: string): Promise<CPOModelCandidate[]> => {
  const modelEndpointPaths = ['charging_station_models', 'charging-station-models', 'models']
  for (const modelEndpointPath of modelEndpointPaths) {
    const endpointUrl = `${apiUrl}/${modelEndpointPath}`
    const modelCandidates: CPOModelCandidate[] = []
    let nextUrl: string | undefined = `${endpointUrl}?page%5Blimit%5D=100`
    while (nextUrl != null) {
      const response = await fetchCPO(nextUrl)
      if ([403, 404, 405].includes(response.status)) {
        nextUrl = undefined
        continue
      }
      if (!response.ok) {
        logger.warn(
          `CPO charging station model listing at '${modelEndpointPath}' failed (${response.status.toString()}), trying fallback model resolution`
        )
        nextUrl = undefined
        continue
      }
      const payload = (await response.json()) as CPOChargingStationListResponse
      for (const resource of payload.data ?? []) {
        const candidate = getModelCandidate(resource, modelEndpointPath)
        if (candidate != null) {
          modelCandidates.push(candidate)
        }
      }
      const candidateNextUrl = payload.links?.next
      if (typeof candidateNextUrl !== 'string' || candidateNextUrl.length === 0) {
        nextUrl = undefined
        continue
      }
      const parsedNextUrl = new URL(candidateNextUrl, endpointUrl)
      const parsedEndpointUrl = new URL(endpointUrl)
      if (
        parsedNextUrl.origin !== parsedEndpointUrl.origin ||
        parsedNextUrl.pathname !== parsedEndpointUrl.pathname
      ) {
        logger.warn(
          `CPO charging station model listing at '${modelEndpointPath}' returned an invalid pagination URL`
        )
        nextUrl = undefined
        continue
      }
      nextUrl = parsedNextUrl.href
    }
    if (modelCandidates.length > 0) {
      return modelCandidates
    }
  }
  return []
}

const getType2ConnectorTypeUuid = async (apiUrl: string): Promise<string> => {
  const response = await fetchCPO(`${apiUrl}/connector_types`)
  if (!response.ok) {
    throw await responseError(response, 'CPO connector type listing')
  }
  const payload = (await response.json()) as { data?: CPOConnectorTypeResource[] }
  const connectorTypes = (payload.data ?? [])
    .map(resource => {
      const uuid = resource.uuid ?? resource.id
      const searchableText = [
        resource.type,
        resource.attributes?.label,
        resource.attributes?.socket,
      ]
        .filter((value): value is string => typeof value === 'string')
        .join(' ')
        .toLowerCase()
      const isType2 =
        /iec[\s_-]*62196[\s_-]*(?:2|t2)\b/.test(searchableText) ||
        /\btype[\s_-]*2\b/.test(searchableText) ||
        /\btyp[\s_-]*2\b/.test(searchableText) ||
        searchableText.includes('mennekes')
      const isCombinedChargingSystem = /\bccs\b|combo[\s_-]*2/.test(searchableText)
      return {
        matches: isType2 && !isCombinedChargingSystem,
        uuid: typeof uuid === 'string' && uuid.length > 0 ? uuid : undefined,
      }
    })
    .filter(
      (connectorType): connectorType is { matches: boolean; uuid: string } =>
        connectorType.uuid != null
    )

  const matchingConnectorTypes = connectorTypes.filter(connectorType => connectorType.matches)
  if (matchingConnectorTypes.length > 0) {
    if (matchingConnectorTypes.length > 1) {
      logger.warn(
        `CPO connector type listing returned ${matchingConnectorTypes.length.toString()} IEC Type 2 matches; using the first one`
      )
    }
    return matchingConnectorTypes[0].uuid
  }
  if (matchingConnectorTypes.length === 0 && connectorTypes.length === 1) {
    return connectorTypes[0].uuid
  }
  throw new Error(
    `CPO Type 2 connector type cannot be determined unambiguously (${matchingConnectorTypes.length.toString()} matching types)`
  )
}

export const getElekeyChargingStationCatalog = async (
  referenceIdentity = 'ABL-EM4-SIM-01'
): Promise<CPOChargingStationCatalog> => {
  const apiUrl = getEnvironmentValue('BE_CPO_API_URL', DEFAULT_CPO_API_URL).replace(/\/+$/, '')
  const endpointUrl = `${apiUrl}/charging_stations/`
  const chargingStationUuids = new Map<string, string>()
  const identities = new Set<string>()
  const modelCandidates: CPOModelCandidate[] = []
  const resourcesByIdentity = new Map<string, CPOChargingStationResource>()
  let referenceResource: CPOChargingStationResource | undefined
  let nextUrl: string | undefined = `${endpointUrl}?page%5Blimit%5D=100`

  while (nextUrl != null) {
    const response = await fetchCPO(nextUrl)
    if (!response.ok) {
      throw await responseError(response, 'CPO charging station listing')
    }
    const listResponse = (await response.json()) as CPOChargingStationListResponse
    for (const entry of listResponse.data ?? []) {
      const chargeBoxIdentity = entry.attributes?.chargeBoxIdentity
      if (typeof chargeBoxIdentity === 'string' && chargeBoxIdentity.length > 0) {
        identities.add(chargeBoxIdentity)
        resourcesByIdentity.set(chargeBoxIdentity, entry)
        if (typeof entry.id === 'string' && entry.id.length > 0) {
          chargingStationUuids.set(chargeBoxIdentity, entry.id)
        }
        const modelCandidate = getModelCandidate(
          entry,
          `charging station '${chargeBoxIdentity}'`
        )
        if (modelCandidate != null) {
          modelCandidates.push(modelCandidate)
        }
        if (chargeBoxIdentity === referenceIdentity) {
          referenceResource = entry
        }
      }
    }

    const candidateNextUrl = listResponse.links?.next
    if (typeof candidateNextUrl !== 'string' || candidateNextUrl.length === 0) {
      nextUrl = undefined
      continue
    }
    const parsedNextUrl = new URL(candidateNextUrl, endpointUrl)
    const parsedEndpointUrl = new URL(endpointUrl)
    if (
      parsedNextUrl.origin !== parsedEndpointUrl.origin ||
      parsedNextUrl.pathname !== parsedEndpointUrl.pathname
    ) {
      throw new Error('CPO charging station listing returned an invalid pagination URL')
    }
    nextUrl = parsedNextUrl.href
  }

  if (referenceResource == null) {
    throw new Error(
      `CPO model cannot be determined: reference charging station '${referenceIdentity}' was not found`
    )
  }

  let modelId = getModelId(referenceResource)
  if (modelId == null && typeof referenceResource.id === 'string') {
    const detailUrl = `${endpointUrl}${encodeURIComponent(referenceResource.id)}`
    const response = await fetchCPO(detailUrl)
    if (!response.ok) {
      throw await responseError(response, `CPO reference charging station '${referenceIdentity}'`)
    }
    const detailResponse = (await response.json()) as {
      data?: CPOChargingStationResource
    }
    if (detailResponse.data != null) {
      modelId = getModelId(detailResponse.data)
      const referenceModelCandidate = getModelCandidate(
        detailResponse.data,
        `reference charging station '${referenceIdentity}'`
      )
      if (referenceModelCandidate != null) {
        modelCandidates.push(referenceModelCandidate)
      }
    }
  }
  if (modelId == null) {
    throw new Error(
      `CPO model cannot be determined from reference charging station '${referenceIdentity}'`
    )
  }

  return { chargingStationUuids, identities, modelCandidates, modelId, resourcesByIdentity }
}

export const resolveElekeyChargingStationModelId = async (
  catalog: CPOChargingStationCatalog,
  input: CPOModelResolutionInput
): Promise<number> => {
  if (input.modelIdEnvironmentVariable != null) {
    const configuredModelId = toPositiveInteger(env[input.modelIdEnvironmentVariable]?.trim())
    if (configuredModelId != null) {
      logger.info(
        `Using be.ENERGISED model ID ${configuredModelId.toString()} for ${input.label} from ${input.modelIdEnvironmentVariable}`
      )
      return configuredModelId
    }
  }

  const referenceIdentities = [
    ...(input.modelReferenceIdentityEnvironmentVariable != null
      ? [env[input.modelReferenceIdentityEnvironmentVariable]?.trim()]
      : []),
    ...(input.modelReferenceIdentities ?? []),
  ].filter((identity): identity is string => identity != null && identity.length > 0)
  for (const referenceIdentity of referenceIdentities) {
    const modelId = getModelId(catalog.resourcesByIdentity.get(referenceIdentity) ?? {})
    if (modelId != null) {
      logger.info(
        `Using be.ENERGISED model ID ${modelId.toString()} for ${input.label} from reference charging station '${referenceIdentity}'`
      )
      return modelId
    }
  }

  const modelSearchTermGroups = input.modelSearchTermGroups ?? []
  if (modelSearchTermGroups.length > 0) {
    const modelCandidates = [
      ...catalog.modelCandidates,
      ...(await getCPOModelCandidates(
        getEnvironmentValue('BE_CPO_API_URL', DEFAULT_CPO_API_URL).replace(/\/+$/, '')
      )),
    ]
    const bestModelCandidate = getBestModelCandidate(modelCandidates, modelSearchTermGroups)
    if (bestModelCandidate != null) {
      logger.info(
        `Using be.ENERGISED model ID ${bestModelCandidate.id.toString()} for ${input.label} from ${bestModelCandidate.source}`
      )
      return bestModelCandidate.id
    }
  }

  throw new Error(
    `No matching be.ENERGISED model found for ${input.label}; set ${
      input.modelIdEnvironmentVariable ?? 'a BE_CPO_MODEL_ID_* override'
    } or ${
      input.modelReferenceIdentityEnvironmentVariable ??
      'a BE_CPO_MODEL_REFERENCE_IDENTITY_* override'
    } to force a model ID`
  )
}

export const deleteElekeyChargingStation = async (
  chargingStationUuid: string,
  chargeBoxIdentity: string
): Promise<void> => {
  const apiUrl = getEnvironmentValue('BE_CPO_API_URL', DEFAULT_CPO_API_URL).replace(/\/+$/, '')
  const response = await fetchCPO(
    `${apiUrl}/charging_stations/${encodeURIComponent(chargingStationUuid)}`,
    { method: 'DELETE' }
  )
  if (!response.ok && response.status !== 404) {
    throw await responseError(response, 'CPO charging station deletion')
  }
  logger.info(`Deleted charging station '${chargeBoxIdentity}' from be.ENERGISED for ELEKEY`)
}

export const provisionElekeyChargingStation = async (
  input: CPOChargingStationInput
): Promise<void> => {
  if (input.modelId == null) {
    throw new Error('CPO model ID was not resolved for the generated charging station')
  }

  const apiUrl = getEnvironmentValue('BE_CPO_API_URL', DEFAULT_CPO_API_URL).replace(/\/+$/, '')
  const url = `${apiUrl}/charging_stations/`
  const connectorTypeUuid = await getType2ConnectorTypeUuid(apiUrl)
  const address = getCPOAddressAttributes(input.location)
  const geolocation = getCPOGeoLocation(input.location)

  const response = await fetchCPO(url, {
    body: JSON.stringify({
      ...(address != null && { address }),
      chargeBoxIdentity: input.chargeBoxIdentity,
      companyUuid: ELEKEY_COMPANY_UUID,
      ...(geolocation != null && { geolocation }),
      label: input.label,
      modelId: input.modelId,
      timeZone: 'Europe/Berlin',
    }),
    headers: {
      'Content-Type': 'application/json',
    },
    method: 'POST',
  })
  if (!response.ok) {
    const error = await responseError(response, 'CPO charging station creation')
    if (response.status === 400 && /chargebox identity already exists/i.test(error.message)) {
      throw new CPOChargeBoxIdentityConflictError(error.message)
    }
    throw error
  }
  const chargingStationUuid = await getCreatedResourceId(response, 'CPO charging station creation')

  const connectorUrl = `${apiUrl}/charging_stations/${encodeURIComponent(chargingStationUuid)}/connectors/`
  const connectorResponse = await fetchCPO(connectorUrl, {
    body: JSON.stringify({
      connectorType: connectorTypeUuid,
      label: 'Connector 1',
      ocppId: 1,
    }),
    headers: {
      'Content-Type': 'application/json',
    },
    method: 'POST',
  })
  if (!connectorResponse.ok) {
    const connectorError = await responseError(connectorResponse, 'CPO connector creation')
    const rollbackResponse = await fetchCPO(
      `${apiUrl}/charging_stations/${encodeURIComponent(chargingStationUuid)}`,
      { method: 'DELETE' }
    )
    if (!rollbackResponse.ok) {
      const rollbackError = await responseError(
        rollbackResponse,
        'CPO charging station rollback'
      )
      throw new Error(`${connectorError.message}; ${rollbackError.message}`)
    }
    throw connectorError
  }
  logger.info(
    `Provisioned charging station '${input.chargeBoxIdentity}' with connector 1 in be.ENERGISED for ELEKEY`
  )
}
