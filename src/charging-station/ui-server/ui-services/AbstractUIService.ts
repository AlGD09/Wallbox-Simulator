import type { AbstractUIServer } from '../AbstractUIServer.js'

import { env } from 'node:process'

import { BaseError, OCPPError } from '../../../exception/index.js'
import {
  BroadcastChannelProcedureName,
  type BroadcastChannelRequestPayload,
  type ChargingStationInfo,
  type ChargingStationOptions,
  ConfigurationSection,
  type JsonObject,
  type JsonType,
  ProcedureName,
  type ProtocolRequest,
  type ProtocolRequestHandler,
  type ProtocolResponse,
  type ProtocolVersion,
  type RequestPayload,
  type ResponsePayload,
  ResponseStatus,
  type StorageConfiguration,
  type UUIDv4,
} from '../../../types/index.js'
import {
  Configuration,
  ensureError,
  getErrorMessage,
  isAsyncFunction,
  isNotEmptyArray,
  logger,
} from '../../../utils/index.js'
import { UIServiceWorkerBroadcastChannel } from '../../broadcast-channel/UIServiceWorkerBroadcastChannel.js'
import {
  CPOChargeBoxIdentityConflictError,
  deleteElekeyChargingStation,
  getElekeyChargingStationCatalog,
  provisionElekeyChargingStation,
} from '../CPOProvisioningService.js'
import { DEFAULT_MAX_STATIONS, isValidNumberOfStations } from '../UIServerSecurity.js'

const moduleName = 'AbstractUIService'
const DEFAULT_ELEKEY_SUPERVISION_PASSWORD = 'QAyIIPeyNXRapEAYydVx'
const ELEKEY_COMPATIBLE_IDENTITY_PREFIX = 'ABL-EM4-SIM'
const MAX_CPO_IDENTITY_ATTEMPTS = 100

interface CPOProvisioningTemplate {
  identityPrefix: string
  label: string
  legacyIdentityPrefixes?: string[]
  protectedSuffixes?: Set<number>
}

const CPO_PROVISIONING_TEMPLATES = new Map<
  string,
  CPOProvisioningTemplate
>([
  [
    'abl-em4-additional',
    {
      identityPrefix: ELEKEY_COMPATIBLE_IDENTITY_PREFIX,
      label: 'ABL eM4 Single',
      protectedSuffixes: new Set([1]),
    },
  ],
  [
    'abb.station-template',
    {
      identityPrefix: ELEKEY_COMPATIBLE_IDENTITY_PREFIX,
      label: 'ABB Terra 53',
      legacyIdentityPrefixes: ['ABB-TERRA-SIM'],
      protectedSuffixes: new Set([1]),
    },
  ],
  [
    'chargex.station-template',
    {
      identityPrefix: ELEKEY_COMPATIBLE_IDENTITY_PREFIX,
      label: 'ChargeX Aqueduct+ (CX-08-1000)',
      legacyIdentityPrefixes: ['CHARGEX-AQUEDUCT-SIM'],
      protectedSuffixes: new Set([1]),
    },
  ],
  [
    'keba.station-template',
    {
      identityPrefix: ELEKEY_COMPATIBLE_IDENTITY_PREFIX,
      label: 'KEBA KC-P30-ES240022-L00 (108 337)',
      legacyIdentityPrefixes: ['KEBA-KC-P30-SIM'],
      protectedSuffixes: new Set([1]),
    },
  ],
  [
    'schneider.station-template',
    {
      identityPrefix: ELEKEY_COMPATIBLE_IDENTITY_PREFIX,
      label: 'Schneider Electric none',
      legacyIdentityPrefixes: ['SCHNEIDER-MONOBLOCK-SIM'],
      protectedSuffixes: new Set([1]),
    },
  ],
  [
    'siemens.station-template',
    {
      identityPrefix: ELEKEY_COMPATIBLE_IDENTITY_PREFIX,
      label: 'Siemens ccbox',
      legacyIdentityPrefixes: ['SIEMENS-SIM'],
      protectedSuffixes: new Set([1]),
    },
  ],
])

interface AddChargingStationsRequestPayload extends RequestPayload {
  cpoLocation?: JsonObject
  numberOfStations: number
  options?: ChargingStationOptions
  template: string
}

const getCpoProvisioningTemplate = (template: string): CPOProvisioningTemplate | undefined =>
  CPO_PROVISIONING_TEMPLATES.get(template)

const getElekeySupervisionPassword = (): string =>
  env.BE_CPO_SUPERVISION_PASSWORD?.trim() || DEFAULT_ELEKEY_SUPERVISION_PASSWORD

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const getCpoProvisionedIdentitySuffix = (
  identity: string,
  provisioningTemplate: CPOProvisioningTemplate,
  options?: { includeLegacyPrefixes?: boolean; includeProtectedSuffixes?: boolean }
): number | undefined => {
  const identityPrefixes = [
    provisioningTemplate.identityPrefix,
    ...(options?.includeLegacyPrefixes === true
      ? (provisioningTemplate.legacyIdentityPrefixes ?? [])
      : []),
  ]
  for (const identityPrefix of identityPrefixes) {
    const match = new RegExp(`^${escapeRegExp(identityPrefix)}-(\\d+)$`, 'i').exec(identity)
    if (match == null) {
      continue
    }
    const suffix = Number.parseInt(match[1], 10)
    return options?.includeProtectedSuffixes === true ||
      provisioningTemplate.protectedSuffixes?.has(suffix) !== true
      ? suffix
      : undefined
  }
  return undefined
}

const isPlainJsonObject = (value: unknown): value is JsonObject =>
  value != null && typeof value === 'object' && !Array.isArray(value)

export abstract class AbstractUIService {
  protected static readonly ProcedureNameToBroadCastChannelProcedureNameMapping = new Map<
    ProcedureName,
    BroadcastChannelProcedureName
  >([
    [ProcedureName.AUTHORIZE, BroadcastChannelProcedureName.AUTHORIZE],
    [ProcedureName.BOOT_NOTIFICATION, BroadcastChannelProcedureName.BOOT_NOTIFICATION],
    [ProcedureName.CLOSE_CONNECTION, BroadcastChannelProcedureName.CLOSE_CONNECTION],
    [ProcedureName.DATA_TRANSFER, BroadcastChannelProcedureName.DATA_TRANSFER],
    [
      ProcedureName.DIAGNOSTICS_STATUS_NOTIFICATION,
      BroadcastChannelProcedureName.DIAGNOSTICS_STATUS_NOTIFICATION,
    ],
    [
      ProcedureName.FIRMWARE_STATUS_NOTIFICATION,
      BroadcastChannelProcedureName.FIRMWARE_STATUS_NOTIFICATION,
    ],
    [
      ProcedureName.GET_15118_EV_CERTIFICATE,
      BroadcastChannelProcedureName.GET_15118_EV_CERTIFICATE,
    ],
    [ProcedureName.GET_CERTIFICATE_STATUS, BroadcastChannelProcedureName.GET_CERTIFICATE_STATUS],
    [ProcedureName.HEARTBEAT, BroadcastChannelProcedureName.HEARTBEAT],
    [ProcedureName.LOCK_CONNECTOR, BroadcastChannelProcedureName.LOCK_CONNECTOR],
    [ProcedureName.LOG_STATUS_NOTIFICATION, BroadcastChannelProcedureName.LOG_STATUS_NOTIFICATION],
    [ProcedureName.METER_VALUES, BroadcastChannelProcedureName.METER_VALUES],
    [
      ProcedureName.NOTIFY_CUSTOMER_INFORMATION,
      BroadcastChannelProcedureName.NOTIFY_CUSTOMER_INFORMATION,
    ],
    [ProcedureName.NOTIFY_REPORT, BroadcastChannelProcedureName.NOTIFY_REPORT],
    [ProcedureName.OPEN_CONNECTION, BroadcastChannelProcedureName.OPEN_CONNECTION],
    [
      ProcedureName.SECURITY_EVENT_NOTIFICATION,
      BroadcastChannelProcedureName.SECURITY_EVENT_NOTIFICATION,
    ],
    [ProcedureName.SET_SUPERVISION_URL, BroadcastChannelProcedureName.SET_SUPERVISION_URL],
    [ProcedureName.SIGN_CERTIFICATE, BroadcastChannelProcedureName.SIGN_CERTIFICATE],
    [
      ProcedureName.START_AUTOMATIC_TRANSACTION_GENERATOR,
      BroadcastChannelProcedureName.START_AUTOMATIC_TRANSACTION_GENERATOR,
    ],
    [ProcedureName.START_CHARGING_STATION, BroadcastChannelProcedureName.START_CHARGING_STATION],
    [ProcedureName.START_TRANSACTION, BroadcastChannelProcedureName.START_TRANSACTION],
    [ProcedureName.STATUS_NOTIFICATION, BroadcastChannelProcedureName.STATUS_NOTIFICATION],
    [
      ProcedureName.STOP_AUTOMATIC_TRANSACTION_GENERATOR,
      BroadcastChannelProcedureName.STOP_AUTOMATIC_TRANSACTION_GENERATOR,
    ],
    [ProcedureName.STOP_CHARGING_STATION, BroadcastChannelProcedureName.STOP_CHARGING_STATION],
    [ProcedureName.STOP_TRANSACTION, BroadcastChannelProcedureName.STOP_TRANSACTION],
    [ProcedureName.TRANSACTION_EVENT, BroadcastChannelProcedureName.TRANSACTION_EVENT],
    [ProcedureName.UNLOCK_CONNECTOR, BroadcastChannelProcedureName.UNLOCK_CONNECTOR],
  ])

  protected readonly requestHandlers: Map<ProcedureName, ProtocolRequestHandler>
  private readonly broadcastChannelRequests: Map<UUIDv4, number>

  private readonly uiServer: AbstractUIServer
  private readonly uiServiceWorkerBroadcastChannel: UIServiceWorkerBroadcastChannel
  private readonly version: ProtocolVersion

  constructor(uiServer: AbstractUIServer, version: ProtocolVersion) {
    this.uiServer = uiServer
    this.version = version
    this.requestHandlers = new Map<ProcedureName, ProtocolRequestHandler>([
      [ProcedureName.ADD_CHARGING_STATIONS, this.handleAddChargingStations.bind(this)],
      [ProcedureName.DELETE_CHARGING_STATIONS, this.handleDeleteChargingStations.bind(this)],
      [ProcedureName.LIST_CHARGING_STATIONS, this.handleListChargingStations.bind(this)],
      [ProcedureName.LIST_TEMPLATES, this.handleListTemplates.bind(this)],
      [ProcedureName.PERFORMANCE_STATISTICS, this.handlePerformanceStatistics.bind(this)],
      [ProcedureName.SIMULATOR_STATE, this.handleSimulatorState.bind(this)],
      [ProcedureName.START_SIMULATOR, this.handleStartSimulator.bind(this)],
      [ProcedureName.STOP_SIMULATOR, this.handleStopSimulator.bind(this)],
    ])
    this.uiServiceWorkerBroadcastChannel = new UIServiceWorkerBroadcastChannel(this)
    this.broadcastChannelRequests = new Map<UUIDv4, number>()
  }

  public deleteBroadcastChannelRequest(uuid: UUIDv4): void {
    this.broadcastChannelRequests.delete(uuid)
  }

  public getBroadcastChannelExpectedResponses(uuid: UUIDv4): number {
    return this.broadcastChannelRequests.get(uuid) ?? 0
  }

  public logPrefix = (modName: string, methodName: string): string => {
    return this.uiServer.logPrefix(modName, methodName, this.version)
  }

  public async requestHandler(request: ProtocolRequest): Promise<ProtocolResponse | undefined> {
    let uuid: undefined | UUIDv4
    let command: ProcedureName | undefined
    let requestPayload: RequestPayload | undefined
    let responsePayload: ResponsePayload | undefined
    try {
      ;[uuid, command, requestPayload] = request

      if (!this.requestHandlers.has(command)) {
        throw new BaseError(
          `'${command}' is not implemented to handle message payload ${JSON.stringify(
            requestPayload,
            undefined,
            2
          )}`
        )
      }

      // Call the request handler to build the response payload
      const requestHandler = this.requestHandlers.get(command)
      if (requestHandler == null) {
        throw new BaseError(`'${command}' request handler not found`)
      }
      if (isAsyncFunction(requestHandler)) {
        responsePayload = await requestHandler(uuid, command, requestPayload)
      } else {
        responsePayload = (
          requestHandler as (
            uuid?: string,
            procedureName?: ProcedureName,
            payload?: RequestPayload
          ) => ResponsePayload | undefined
        )(uuid, command, requestPayload)
      }
    } catch (error) {
      // Log
      logger.error(`${this.logPrefix(moduleName, 'requestHandler')} Handle request error:`, error)
      responsePayload = {
        command,
        errorDetails: error instanceof OCPPError ? error.details : undefined,
        errorMessage: getErrorMessage(error),
        errorStack: error instanceof Error ? error.stack : undefined,
        hashIds: requestPayload?.hashIds,
        requestPayload,
        responsePayload,
        status: ResponseStatus.FAILURE,
      } satisfies ResponsePayload
    }
    if (responsePayload != null) {
      if (uuid != null) {
        return this.uiServer.buildProtocolResponse(uuid, responsePayload)
      }
      logger.warn(
        `${this.logPrefix(moduleName, 'requestHandler')} UUID is not defined in the request:`,
        request
      )
      return undefined
    }
  }

  // public sendRequest (
  //   uuid: UUIDv4,
  //   procedureName: ProcedureName,
  //   requestPayload: RequestPayload
  // ): void {
  //   this.uiServer.sendRequest(
  //     this.uiServer.buildProtocolRequest(uuid, procedureName, requestPayload)
  //   )
  // }

  public sendResponse(uuid: UUIDv4, responsePayload: ResponsePayload): void {
    if (this.uiServer.hasResponseHandler(uuid)) {
      this.uiServer.sendResponse(this.uiServer.buildProtocolResponse(uuid, responsePayload))
    } else {
      logger.warn(`${this.logPrefix(moduleName, 'sendResponse')} Response handler not found:`, {
        responsePayload,
        uuid,
      })
    }
  }

  public stop(): void {
    this.broadcastChannelRequests.clear()
    this.uiServiceWorkerBroadcastChannel.close()
  }

  protected handleProtocolRequest(
    uuid: UUIDv4,
    procedureName: ProcedureName,
    payload: RequestPayload
  ): void {
    const broadCastChannelProcedureName =
      AbstractUIService.ProcedureNameToBroadCastChannelProcedureNameMapping.get(procedureName)
    if (broadCastChannelProcedureName == null) {
      throw new BaseError(`No broadcast channel mapping for procedure '${procedureName}'`)
    }
    this.sendBroadcastChannelRequest(uuid, broadCastChannelProcedureName, payload)
  }

  private async handleDeleteChargingStations(
    uuid?: UUIDv4,
    _procedureName?: ProcedureName,
    requestPayload?: RequestPayload
  ): Promise<undefined> {
    if (uuid == null || requestPayload == null) {
      throw new BaseError('Invalid delete charging stations request')
    }
    const generatedStations = (requestPayload.hashIds ?? [])
      .map(hashId => this.uiServer.getChargingStationData(hashId))
      .filter(data => {
        const chargingStationId = data?.stationInfo.chargingStationId
        const templateName = data?.stationInfo.templateName
        const provisioningTemplate =
          typeof templateName === 'string' ? getCpoProvisioningTemplate(templateName) : undefined
        return (
          typeof chargingStationId === 'string' &&
          provisioningTemplate != null &&
          getCpoProvisionedIdentitySuffix(chargingStationId, provisioningTemplate, {
            includeLegacyPrefixes: true,
          }) != null
        )
      })

    if (generatedStations.length > 0) {
      const catalog = await getElekeyChargingStationCatalog()
      for (const data of generatedStations) {
        const chargingStationId = data?.stationInfo.chargingStationId
        if (chargingStationId == null) {
          continue
        }
        const chargingStationUuid = catalog.chargingStationUuids.get(chargingStationId)
        if (chargingStationUuid != null) {
          await deleteElekeyChargingStation(chargingStationUuid, chargingStationId)
        } else {
          logger.warn(
            `${this.logPrefix(moduleName, 'handleDeleteChargingStations')} Charging station '${chargingStationId}' is already absent from be.ENERGISED`
          )
        }
      }
    }

    this.sendBroadcastChannelRequest(
      uuid,
      BroadcastChannelProcedureName.DELETE_CHARGING_STATIONS,
      requestPayload
    )
    return undefined
  }

  private async handleAddChargingStations(
    _uuid?: UUIDv4,
    _procedureName?: ProcedureName,
    requestPayload?: RequestPayload
  ): Promise<ResponsePayload> {
    const { cpoLocation, numberOfStations, options, template } =
      requestPayload as AddChargingStationsRequestPayload
    if (!this.uiServer.getBootstrap().getState().started) {
      return {
        errorMessage:
          'Cannot add charging station(s) while the charging stations simulator is not started',
        status: ResponseStatus.FAILURE,
      } satisfies ResponsePayload
    }
    if (
      typeof template !== 'string' ||
      typeof numberOfStations !== 'number' ||
      !Number.isInteger(numberOfStations) ||
      numberOfStations <= 0
    ) {
      return {
        errorMessage: 'Invalid request payload',
        status: ResponseStatus.FAILURE,
      } satisfies ResponsePayload
    }
    if (!isValidNumberOfStations(numberOfStations, DEFAULT_MAX_STATIONS)) {
      return {
        errorMessage: `Number of stations must be between 1 and ${String(DEFAULT_MAX_STATIONS)}`,
        status: ResponseStatus.FAILURE,
      } satisfies ResponsePayload
    }
    if (cpoLocation != null && !isPlainJsonObject(cpoLocation)) {
      return {
        errorMessage: 'Charging station location must be a JSON object',
        status: ResponseStatus.FAILURE,
      } satisfies ResponsePayload
    }
    if (!this.uiServer.hasChargingStationTemplates(template)) {
      return {
        errorMessage: `Template '${template}' not found`,
        status: ResponseStatus.FAILURE,
      } satisfies ResponsePayload
    }
    if (
      template === 'abl-em4' &&
      this.uiServer
        .listChargingStationData()
        .some(data => data.stationInfo.templateName === 'abl-em4')
    ) {
      return {
        errorMessage:
          "The existing ABL eM4 station cannot be added twice. Use template 'abl-em4-additional' for another wallbox",
        status: ResponseStatus.FAILURE,
      } satisfies ResponsePayload
    }
    const chargingStationId = options?.chargingStationId?.trim()
    const supervisionUser = options?.supervisionUser?.trim()
    const supervisionPassword = options?.supervisionPassword
    if (
      template !== 'abl-em4-additional' &&
      chargingStationId != null &&
      chargingStationId.length > 0
    ) {
      if (numberOfStations !== 1) {
        return {
          errorMessage: 'A custom charging station ID can only be used when adding one station',
          status: ResponseStatus.FAILURE,
        } satisfies ResponsePayload
      }
      if (!/^[A-Za-z0-9._:-]{1,64}$/.test(chargingStationId)) {
        return {
          errorMessage:
            'Charging station ID must contain 1-64 letters, numbers, dots, underscores, colons, or hyphens',
          status: ResponseStatus.FAILURE,
        } satisfies ResponsePayload
      }
      if (
        this.uiServer
          .listChargingStationData()
          .some(data => data.stationInfo.chargingStationId === chargingStationId)
      ) {
        return {
          errorMessage: `Charging station ID '${chargingStationId}' already exists`,
          status: ResponseStatus.FAILURE,
        } satisfies ResponsePayload
      }
      if (options != null) {
        options.chargingStationId = chargingStationId
      }
    }
    const hasSupervisionUser = (supervisionUser?.length ?? 0) > 0
    const hasSupervisionPassword = (supervisionPassword?.length ?? 0) > 0
    if (template !== 'abl-em4-additional' && hasSupervisionUser !== hasSupervisionPassword) {
      return {
        errorMessage: 'CPMS username and password must be provided together',
        status: ResponseStatus.FAILURE,
      } satisfies ResponsePayload
    }
    if (supervisionUser?.includes(':') === true) {
      return {
        errorMessage: 'CPMS username must not contain a colon',
        status: ResponseStatus.FAILURE,
      } satisfies ResponsePayload
    }
    if (options != null && supervisionUser != null) {
      options.supervisionUser = supervisionUser
    }
    const provisioningTemplate = getCpoProvisioningTemplate(template)
    let nextGeneratedChargingStationSuffix: number | undefined
    let generatedChargingStationModelId: number | undefined
    if (provisioningTemplate != null) {
      const catalog = await getElekeyChargingStationCatalog()
      const knownChargingStationIds = catalog.identities
      generatedChargingStationModelId = catalog.modelId
      for (const data of this.uiServer.listChargingStationData()) {
        if (data.stationInfo.chargingStationId != null) {
          knownChargingStationIds.add(data.stationInfo.chargingStationId)
        }
      }
      const highestSuffix = [...knownChargingStationIds].reduce((highest, identity) => {
        const suffix = getCpoProvisionedIdentitySuffix(identity, provisioningTemplate, {
          includeProtectedSuffixes: true,
        })
        return suffix != null ? Math.max(highest, suffix) : highest
      }, 0)
      nextGeneratedChargingStationSuffix = highestSuffix + 1
    }
    const succeededStationInfos: ChargingStationInfo[] = []
    const failedStationInfos: ChargingStationInfo[] = []
    let err: Error | undefined
    for (let i = 0; i < numberOfStations; i++) {
      let stationInfo: ChargingStationInfo | undefined
      try {
        let generatedChargingStationId: string | undefined
        if (nextGeneratedChargingStationSuffix != null) {
          if (generatedChargingStationModelId == null) {
            throw new Error('CPO model ID was not resolved for the generated charging station')
          }
          for (let attempt = 0; attempt < MAX_CPO_IDENTITY_ATTEMPTS; attempt++) {
            if (provisioningTemplate == null) {
              throw new Error('CPO provisioning template was not resolved')
            }
            const candidateSuffix = nextGeneratedChargingStationSuffix.toString().padStart(2, '0')
            const candidateChargingStationId = `${provisioningTemplate.identityPrefix}-${candidateSuffix}`
            ++nextGeneratedChargingStationSuffix
            try {
              await provisionElekeyChargingStation({
                chargeBoxIdentity: candidateChargingStationId,
                label: `${provisioningTemplate.label} ${candidateSuffix}`,
                ...(cpoLocation != null && { location: cpoLocation }),
                modelId: generatedChargingStationModelId,
              })
              generatedChargingStationId = candidateChargingStationId
              break
            } catch (error) {
              if (error instanceof CPOChargeBoxIdentityConflictError) {
                logger.warn(
                  `${this.logPrefix(moduleName, 'handleAddChargingStations')} Charging station identity '${candidateChargingStationId}' is still reserved in be.ENERGISED, trying the next suffix`
                )
                continue
              }
              throw error
            }
          }
          if (generatedChargingStationId == null) {
            throw new Error(
              `No free CPO charging station identity found after ${MAX_CPO_IDENTITY_ATTEMPTS.toString()} attempts`
            )
          }
        }
        const stationOptions: ChargingStationOptions = {
          ...options,
          ...(generatedChargingStationId != null && {
            chargeBoxIdentity: generatedChargingStationId,
            chargingStationId: generatedChargingStationId,
            supervisionPassword: options?.supervisionPassword ?? getElekeySupervisionPassword(),
            supervisionUser: generatedChargingStationId,
          }),
        }
        stationInfo = await this.uiServer
          .getBootstrap()
          .addChargingStation(
            this.uiServer.getBootstrap().getLastContiguousIndex(template) + 1,
            `${template}.json`,
            stationOptions
          )
        if (stationInfo != null) {
          succeededStationInfos.push(stationInfo)
        }
      } catch (error) {
        err = ensureError(error)
        if (stationInfo != null) {
          failedStationInfos.push(stationInfo)
        }
        if (provisioningTemplate != null) {
          break
        }
      }
    }
    return {
      status: err != null ? ResponseStatus.FAILURE : ResponseStatus.SUCCESS,
      ...(isNotEmptyArray(succeededStationInfos) && {
        hashIdsSucceeded: succeededStationInfos.map(stationInfo => stationInfo.hashId),
      }),
      ...(isNotEmptyArray(failedStationInfos) && {
        hashIdsFailed: failedStationInfos.map(stationInfo => stationInfo.hashId),
      }),
      ...(err != null && { errorMessage: err.message, errorStack: err.stack }),
    } satisfies ResponsePayload
  }

  private handleListChargingStations(): ResponsePayload {
    return {
      chargingStations: this.uiServer.listChargingStationData() as JsonType[],
      status: ResponseStatus.SUCCESS,
    } satisfies ResponsePayload
  }

  private handleListTemplates(): ResponsePayload {
    return {
      status: ResponseStatus.SUCCESS,
      templates: this.uiServer.getChargingStationTemplates(),
    } satisfies ResponsePayload
  }

  private handlePerformanceStatistics(): ResponsePayload {
    if (
      Configuration.getConfigurationSection<StorageConfiguration>(
        ConfigurationSection.performanceStorage
      ).enabled !== true
    ) {
      return {
        errorMessage: 'Performance statistics storage is not enabled',
        status: ResponseStatus.FAILURE,
      } satisfies ResponsePayload
    }
    try {
      return {
        performanceStatistics: [
          ...(this.uiServer.getBootstrap().getPerformanceStatistics() ?? []),
        ] as JsonType[],
        status: ResponseStatus.SUCCESS,
      } satisfies ResponsePayload
    } catch (error) {
      return {
        errorMessage: getErrorMessage(error),
        errorStack: error instanceof Error ? error.stack : undefined,
        status: ResponseStatus.FAILURE,
      } satisfies ResponsePayload
    }
  }

  private handleSimulatorState(): ResponsePayload {
    try {
      return {
        state: this.uiServer.getBootstrap().getState() as unknown as JsonObject,
        status: ResponseStatus.SUCCESS,
      } satisfies ResponsePayload
    } catch (error) {
      return {
        errorMessage: getErrorMessage(error),
        errorStack: error instanceof Error ? error.stack : undefined,
        status: ResponseStatus.FAILURE,
      } satisfies ResponsePayload
    }
  }

  private async handleStartSimulator(): Promise<ResponsePayload> {
    try {
      await this.uiServer.getBootstrap().start()
      return { status: ResponseStatus.SUCCESS }
    } catch (error) {
      return {
        errorMessage: getErrorMessage(error),
        errorStack: error instanceof Error ? error.stack : undefined,
        status: ResponseStatus.FAILURE,
      } satisfies ResponsePayload
    }
  }

  private async handleStopSimulator(): Promise<ResponsePayload> {
    try {
      await this.uiServer.getBootstrap().stop()
      return { status: ResponseStatus.SUCCESS }
    } catch (error) {
      return {
        errorMessage: getErrorMessage(error),
        errorStack: error instanceof Error ? error.stack : undefined,
        status: ResponseStatus.FAILURE,
      } satisfies ResponsePayload
    }
  }

  private sendBroadcastChannelRequest(
    uuid: UUIDv4,
    procedureName: BroadcastChannelProcedureName,
    payload: BroadcastChannelRequestPayload
  ): void {
    if (isNotEmptyArray(payload.hashIds)) {
      payload.hashIds = payload.hashIds
        .map(hashId => {
          if (this.uiServer.hasChargingStationData(hashId)) {
            return hashId
          }
          logger.warn(
            `${this.logPrefix(
              moduleName,
              'sendBroadcastChannelRequest'
            )} Charging station with hashId '${hashId}' not found`
          )
          return undefined
        })
        .filter((hashId): hashId is string => hashId != null)
    } else {
      delete payload.hashIds
    }
    const expectedNumberOfResponses = Array.isArray(payload.hashIds)
      ? payload.hashIds.length
      : this.uiServer.getChargingStationsCount()
    if (expectedNumberOfResponses === 0) {
      throw new BaseError(
        'hashIds array in the request payload does not contain any valid charging station hashId'
      )
    }
    this.uiServiceWorkerBroadcastChannel.sendRequest([uuid, procedureName, payload])
    this.broadcastChannelRequests.set(uuid, expectedNumberOfResponses)
  }
}
