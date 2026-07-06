/**
 * @file Tests for AbstractUIService
 * @description Unit tests for abstract UI service base class functionality
 */

import assert from 'node:assert/strict'
import { env } from 'node:process'
import { afterEach, describe, it } from 'node:test'

import { ProcedureName, ProtocolVersion, ResponseStatus } from '../../../../src/types/index.js'
import { standardCleanup } from '../../../helpers/TestLifecycleHelpers.js'
import { TEST_HASH_ID, TEST_UUID } from '../UIServerTestConstants.js'
import {
  createMockBootstrap,
  createMockChargingStationData,
  createMockUIServerConfiguration,
  createProtocolRequest,
  TestableUIWebSocketServer,
} from '../UIServerTestUtils.js'

await describe('AbstractUIService', async () => {
  afterEach(() => {
    standardCleanup()
  })
  await it('should check response handler existence before sending', () => {
    const config = createMockUIServerConfiguration()
    const server = new TestableUIWebSocketServer(config)

    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])
    const service = server.getUIService(ProtocolVersion['0.0.1'])

    assert.notStrictEqual(service, undefined)
    if (service != null) {
      service.sendResponse(TEST_UUID, { status: ResponseStatus.SUCCESS })
      service.stop()
    }

    assert.strictEqual(server.hasResponseHandler(TEST_UUID), false)
  })

  await it('should return charging stations list for LIST_CHARGING_STATIONS', async () => {
    const config = createMockUIServerConfiguration()
    const server = new TestableUIWebSocketServer(config)

    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])

    server.setChargingStationData(TEST_HASH_ID, createMockChargingStationData(TEST_HASH_ID))

    const service = server.getUIService(ProtocolVersion['0.0.1'])

    const request = createProtocolRequest(TEST_UUID, ProcedureName.LIST_CHARGING_STATIONS, {})

    assert.notStrictEqual(service, undefined)
    if (service != null) {
      const response = await service.requestHandler(request)

      assert.notStrictEqual(response, undefined)
      if (response != null) {
        assert.strictEqual(response[0], TEST_UUID)
        assert.strictEqual(response[1].status, ResponseStatus.SUCCESS)
        assert.notStrictEqual(response[1].chargingStations, undefined)
        assert.ok(Array.isArray(response[1].chargingStations))
      }
      service.stop()
    }
  })

  await it('should return templates list for LIST_TEMPLATES', async () => {
    const config = createMockUIServerConfiguration()
    const server = new TestableUIWebSocketServer(config)

    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])

    server.setChargingStationTemplates(['template1.json', 'template2.json'])

    const service = server.getUIService(ProtocolVersion['0.0.1'])

    const request = createProtocolRequest(TEST_UUID, ProcedureName.LIST_TEMPLATES, {})

    assert.notStrictEqual(service, undefined)
    if (service != null) {
      const response = await service.requestHandler(request)

      assert.notStrictEqual(response, undefined)
      if (response != null) {
        assert.strictEqual(response[0], TEST_UUID)
        assert.strictEqual(response[1].status, ResponseStatus.SUCCESS)
        const templates = response[1].templates
        if (!Array.isArray(templates)) {
          assert.fail('Expected templates to be an array')
        }
        assert.ok(templates.includes('template1.json'))
        assert.ok(templates.includes('template2.json'))
      }
      service.stop()
    }
  })

  await it('should return failure response for unknown procedure', async () => {
    const config = createMockUIServerConfiguration()
    const server = new TestableUIWebSocketServer(config)

    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])

    const service = server.getUIService(ProtocolVersion['0.0.1'])

    const request = createProtocolRequest(TEST_UUID, 'UnknownProcedure' as ProcedureName, {})

    assert.notStrictEqual(service, undefined)
    if (service != null) {
      const response = await service.requestHandler(request)

      assert.notStrictEqual(response, undefined)
      if (response != null) {
        assert.strictEqual(response[0], TEST_UUID)
        assert.strictEqual(response[1].status, ResponseStatus.FAILURE)
        assert.notStrictEqual(response[1].errorMessage, undefined)
      }
      service.stop()
    }
  })

  await it('should initialize broadcast channel expected responses to 0', () => {
    const config = createMockUIServerConfiguration()
    const server = new TestableUIWebSocketServer(config)

    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])

    const service = server.getUIService(ProtocolVersion['0.0.1'])

    assert.notStrictEqual(service, undefined)
    if (service != null) {
      assert.strictEqual(service.getBroadcastChannelExpectedResponses(TEST_UUID), 0)
      service.stop()
    }
  })

  await it('should cleanup broadcast channel on service stop', () => {
    const config = createMockUIServerConfiguration()
    const server = new TestableUIWebSocketServer(config)

    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])

    const service = server.getUIService(ProtocolVersion['0.0.1'])

    assert.notStrictEqual(service, undefined)
    if (service != null) {
      service.stop()
      assert.strictEqual(service.getBroadcastChannelExpectedResponses(TEST_UUID), 0)
    }
  })

  await it('should return failure response when request handler throws', async () => {
    const config = createMockUIServerConfiguration()
    const server = new TestableUIWebSocketServer(config)

    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])

    const service = server.getUIService(ProtocolVersion['0.0.1'])

    const request = createProtocolRequest(TEST_UUID, ProcedureName.ADD_CHARGING_STATIONS, {})

    assert.notStrictEqual(service, undefined)
    if (service != null) {
      const response = await service.requestHandler(request)

      assert.notStrictEqual(response, undefined)
      if (response != null) {
        assert.strictEqual(response[0], TEST_UUID)
        assert.strictEqual(response[1].status, ResponseStatus.FAILURE)
      }
      service.stop()
    }
  })

  await it('should protect an existing fixed ABL eM4 station from duplication', async () => {
    const config = createMockUIServerConfiguration()
    const stoppedBootstrap = createMockBootstrap()
    const server = new TestableUIWebSocketServer(config, {
      ...stoppedBootstrap,
      getState: () => ({ ...stoppedBootstrap.getState(), started: true }),
    })

    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])
    server.setChargingStationTemplates(['abl-em4'])
    const chargingStationData = createMockChargingStationData(TEST_HASH_ID)
    chargingStationData.stationInfo.templateName = 'abl-em4'
    server.setChargingStationData(TEST_HASH_ID, chargingStationData)

    const service = server.getUIService(ProtocolVersion['0.0.1'])
    const request = createProtocolRequest(TEST_UUID, ProcedureName.ADD_CHARGING_STATIONS, {
      numberOfStations: 1,
      template: 'abl-em4',
    })

    assert.notStrictEqual(service, undefined)
    if (service != null) {
      const response = await service.requestHandler(request)

      assert.notStrictEqual(response, undefined)
      if (response != null) {
        assert.strictEqual(response[1].status, ResponseStatus.FAILURE)
        assert.strictEqual(typeof response[1].errorMessage, 'string')
        if (typeof response[1].errorMessage === 'string') {
          assert.match(response[1].errorMessage, /cannot be added twice/)
        }
      }
      service.stop()
    }
  })

  await it('should provision sequential ABL eM4 identities before adding them locally', async t => {
    const apiUrl = 'https://example.test/api/cpoapi/v1'
    const tokenUrl = 'https://auth.example.test/token'
    const originalEnvironment = {
      apiUrl: env.BE_CPO_API_URL,
      clientId: env.BE_CPO_CLIENT_ID,
      clientSecret: env.BE_CPO_CLIENT_SECRET,
      supervisionPassword: env.BE_CPO_SUPERVISION_PASSWORD,
      tokenUrl: env.BE_CPO_TOKEN_URL,
    }
    env.BE_CPO_API_URL = apiUrl
    env.BE_CPO_CLIENT_ID = 'test-client'
    env.BE_CPO_CLIENT_SECRET = 'test-secret'
    env.BE_CPO_TOKEN_URL = tokenUrl

    const locallyAddedIds: string[] = []
    const attemptedProvisioningIds: string[] = []
    const remotelyProvisionedIds: string[] = []
    const connectorStationUuids: string[] = []
    const stoppedBootstrap = createMockBootstrap()
    const server = new TestableUIWebSocketServer(createMockUIServerConfiguration(), {
      ...stoppedBootstrap,
      addChargingStation: (_index, _templateFile, options) => {
        const chargingStationId = options?.chargingStationId
        assert.strictEqual(typeof chargingStationId, 'string')
        if (typeof chargingStationId !== 'string') {
          throw new TypeError('Missing generated charging station ID')
        }
        assert.strictEqual(options?.supervisionUser, chargingStationId)
        assert.strictEqual(options?.supervisionPassword, 'QAyIIPeyNXRapEAYydVx')
        locallyAddedIds.push(chargingStationId)
        return Promise.resolve({
          ...createMockChargingStationData(chargingStationId).stationInfo,
          chargingStationId,
          hashId: chargingStationId,
        })
      },
      getState: () => ({ ...stoppedBootstrap.getState(), started: true }),
    })
    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])
    server.setChargingStationTemplates(['abl-em4-additional'])

    t.mock.method(
      globalThis,
      'fetch',
      (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        if (url === tokenUrl) {
          return Promise.resolve(
            new Response(JSON.stringify({ access_token: 'test-token', expires_in: 3600 }), {
              headers: { 'Content-Type': 'application/json' },
              status: 200,
            })
          )
        }
        if (new URL(url).pathname === '/api/cpoapi/v1/connector_types') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                data: [{ type: 'IEC_62196_T2', uuid: 'type-2-uuid' }],
              }),
              { headers: { 'Content-Type': 'application/json' }, status: 200 }
            )
          )
        }
        if (init?.method == null) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                data: [
                  {
                    attributes: { chargeBoxIdentity: 'ABL-EM4-SIM-01', modelId: 7 },
                  },
                  { attributes: { chargeBoxIdentity: 'ABL-EM4-SIM-04' } },
                ],
                links: { next: null },
              }),
              { headers: { 'Content-Type': 'application/json' }, status: 200 }
            )
          )
        }
        const parsedUrl = new URL(url)
        const connectorMatch = /^\/api\/cpoapi\/v1\/charging_stations\/([^/]+)\/connectors\/$/.exec(
          parsedUrl.pathname
        )
        if (connectorMatch != null) {
          assert.deepStrictEqual(JSON.parse(init.body as string), {
            connectorType: 'type-2-uuid',
            label: 'Connector 1',
            ocppId: 1,
          })
          connectorStationUuids.push(connectorMatch[1])
          return Promise.resolve(
            new Response(JSON.stringify({ id: `${connectorMatch[1]}-connector` }), {
              headers: { 'Content-Type': 'application/json' },
              status: 201,
            })
          )
        }
        assert.strictEqual(parsedUrl.pathname, '/api/cpoapi/v1/charging_stations/')
        const body = JSON.parse(init.body as string) as {
          chargeBoxIdentity: string
          modelId: number
        }
        assert.strictEqual(body.modelId, 7)
        attemptedProvisioningIds.push(body.chargeBoxIdentity)
        if (body.chargeBoxIdentity === 'ABL-EM4-SIM-05') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                data: null,
                errors: [
                  {
                    status: 400,
                    title: 'chargebox identity already exists with uuid: deleted-station-uuid',
                  },
                ],
              }),
              { headers: { 'Content-Type': 'application/json' }, status: 400 }
            )
          )
        }
        remotelyProvisionedIds.push(body.chargeBoxIdentity)
        return Promise.resolve(
          new Response(JSON.stringify({ id: `${body.chargeBoxIdentity}-uuid` }), {
            headers: { 'Content-Type': 'application/json' },
            status: 201,
          })
        )
      }
    )

    const service = server.getUIService(ProtocolVersion['0.0.1'])
    const request = createProtocolRequest(TEST_UUID, ProcedureName.ADD_CHARGING_STATIONS, {
      numberOfStations: 2,
      options: {},
      template: 'abl-em4-additional',
    })

    try {
      assert.notStrictEqual(service, undefined)
      const response = await service?.requestHandler(request)
      assert.strictEqual(response?.[1].status, ResponseStatus.SUCCESS)
      assert.deepStrictEqual(attemptedProvisioningIds, [
        'ABL-EM4-SIM-05',
        'ABL-EM4-SIM-06',
        'ABL-EM4-SIM-07',
      ])
      assert.deepStrictEqual(remotelyProvisionedIds, ['ABL-EM4-SIM-06', 'ABL-EM4-SIM-07'])
      assert.deepStrictEqual(connectorStationUuids, ['ABL-EM4-SIM-06-uuid', 'ABL-EM4-SIM-07-uuid'])
      assert.deepStrictEqual(locallyAddedIds, ['ABL-EM4-SIM-06', 'ABL-EM4-SIM-07'])
    } finally {
      service?.stop()
      for (const [key, value] of Object.entries({
        BE_CPO_API_URL: originalEnvironment.apiUrl,
        BE_CPO_CLIENT_ID: originalEnvironment.clientId,
        BE_CPO_CLIENT_SECRET: originalEnvironment.clientSecret,
        BE_CPO_SUPERVISION_PASSWORD: originalEnvironment.supervisionPassword,
        BE_CPO_TOKEN_URL: originalEnvironment.tokenUrl,
      })) {
        if (value == null) {
          Reflect.deleteProperty(env, key)
        } else {
          env[key] = value
        }
      }
    }
  })

  await it('should provision selected non-ABL wallbox types before adding them locally', async t => {
    const apiUrl = 'https://example.test/api/cpoapi/v1'
    const tokenUrl = 'https://auth.example.test/token'
    const originalEnvironment = {
      apiUrl: env.BE_CPO_API_URL,
      clientId: env.BE_CPO_CLIENT_ID,
      clientSecret: env.BE_CPO_CLIENT_SECRET,
      supervisionPassword: env.BE_CPO_SUPERVISION_PASSWORD,
      tokenUrl: env.BE_CPO_TOKEN_URL,
    }
    env.BE_CPO_API_URL = apiUrl
    env.BE_CPO_CLIENT_ID = 'test-client'
    env.BE_CPO_CLIENT_SECRET = 'test-secret'
    env.BE_CPO_TOKEN_URL = tokenUrl

    const locallyAdded: { id: string; templateFile: string }[] = []
    const remotelyProvisionedIds: string[] = []
    const stoppedBootstrap = createMockBootstrap()
    const server = new TestableUIWebSocketServer(createMockUIServerConfiguration(), {
      ...stoppedBootstrap,
      addChargingStation: (_index, templateFile, options) => {
        const chargingStationId = options?.chargingStationId
        assert.strictEqual(typeof chargingStationId, 'string')
        if (typeof chargingStationId !== 'string') {
          throw new TypeError('Missing generated charging station ID')
        }
        assert.strictEqual(options?.supervisionUser, chargingStationId)
        assert.strictEqual(options?.supervisionPassword, 'QAyIIPeyNXRapEAYydVx')
        locallyAdded.push({ id: chargingStationId, templateFile })
        return Promise.resolve({
          ...createMockChargingStationData(chargingStationId).stationInfo,
          chargingStationId,
          hashId: chargingStationId,
          templateName: 'abb.station-template',
        })
      },
      getState: () => ({ ...stoppedBootstrap.getState(), started: true }),
    })
    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])
    server.setChargingStationTemplates(['abb.station-template'])

    t.mock.method(
      globalThis,
      'fetch',
      (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        if (url === tokenUrl) {
          return Promise.resolve(
            new Response(JSON.stringify({ access_token: 'test-token', expires_in: 3600 }), {
              headers: { 'Content-Type': 'application/json' },
              status: 200,
            })
          )
        }
        const parsedUrl = new URL(url)
        if (parsedUrl.pathname === '/api/cpoapi/v1/charging_station_models') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                data: [
                  {
                    attributes: {
                      manufacturer: 'ABB',
                      model: 'Terra 53',
                    },
                    id: '23',
                  },
                ],
                links: { next: null },
              }),
              {
                headers: { 'Content-Type': 'application/json' },
                status: 200,
              }
            )
          )
        }
        if (parsedUrl.pathname === '/api/cpoapi/v1/connector_types') {
          return Promise.resolve(
            new Response(
              JSON.stringify({ data: [{ type: 'IEC_62196_T2', uuid: 'type-2-uuid' }] }),
              {
                headers: { 'Content-Type': 'application/json' },
                status: 200,
              }
            )
          )
        }
        if (init?.method == null) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                data: [{ attributes: { chargeBoxIdentity: 'ABL-EM4-SIM-01', modelId: 7 } }],
                links: { next: null },
              }),
              { headers: { 'Content-Type': 'application/json' }, status: 200 }
            )
          )
        }
        const connectorMatch = /^\/api\/cpoapi\/v1\/charging_stations\/([^/]+)\/connectors\/$/.exec(
          parsedUrl.pathname
        )
        if (connectorMatch != null) {
          return Promise.resolve(
            new Response(JSON.stringify({ id: `${connectorMatch[1]}-connector` }), {
              headers: { 'Content-Type': 'application/json' },
              status: 201,
            })
          )
        }
        const body = JSON.parse(init.body as string) as {
          chargeBoxIdentity: string
          label: string
          modelId: number
        }
        assert.strictEqual(body.chargeBoxIdentity, 'ABL-EM4-SIM-02')
        assert.strictEqual(body.label, 'ABB Terra 53 02')
        assert.strictEqual(body.modelId, 7)
        remotelyProvisionedIds.push(body.chargeBoxIdentity)
        return Promise.resolve(
          new Response(JSON.stringify({ id: `${body.chargeBoxIdentity}-uuid` }), {
            headers: { 'Content-Type': 'application/json' },
            status: 201,
          })
        )
      }
    )

    const service = server.getUIService(ProtocolVersion['0.0.1'])
    const request = createProtocolRequest(TEST_UUID, ProcedureName.ADD_CHARGING_STATIONS, {
      numberOfStations: 1,
      template: 'abb.station-template',
    })

    try {
      assert.notStrictEqual(service, undefined)
      const response = await service?.requestHandler(request)
      assert.strictEqual(response?.[1].status, ResponseStatus.SUCCESS)
      assert.deepStrictEqual(remotelyProvisionedIds, ['ABL-EM4-SIM-02'])
      assert.deepStrictEqual(locallyAdded, [
        { id: 'ABL-EM4-SIM-02', templateFile: 'abb.station-template.json' },
      ])
    } finally {
      service?.stop()
      for (const [key, value] of Object.entries({
        BE_CPO_API_URL: originalEnvironment.apiUrl,
        BE_CPO_CLIENT_ID: originalEnvironment.clientId,
        BE_CPO_CLIENT_SECRET: originalEnvironment.clientSecret,
        BE_CPO_SUPERVISION_PASSWORD: originalEnvironment.supervisionPassword,
        BE_CPO_TOKEN_URL: originalEnvironment.tokenUrl,
      })) {
        if (value == null) {
          Reflect.deleteProperty(env, key)
        } else {
          env[key] = value
        }
      }
    }
  })

  await it('should provision a non-ABL wallbox with the ABL reference model ID when no CPO model ID matches', async t => {
    const apiUrl = 'https://example.test/api/cpoapi/v1'
    const tokenUrl = 'https://auth.example.test/token'
    const originalEnvironment = {
      apiUrl: env.BE_CPO_API_URL,
      clientId: env.BE_CPO_CLIENT_ID,
      clientSecret: env.BE_CPO_CLIENT_SECRET,
      tokenUrl: env.BE_CPO_TOKEN_URL,
    }
    env.BE_CPO_API_URL = apiUrl
    env.BE_CPO_CLIENT_ID = 'test-client'
    env.BE_CPO_CLIENT_SECRET = 'test-secret'
    env.BE_CPO_TOKEN_URL = tokenUrl

    let remoteCreatePayload: Record<string, unknown> | undefined
    const stoppedBootstrap = createMockBootstrap()
    const server = new TestableUIWebSocketServer(createMockUIServerConfiguration(), {
      ...stoppedBootstrap,
      addChargingStation: (_index, templateFile, options) => {
        assert.strictEqual(templateFile, 'abb.station-template.json')
        assert.strictEqual(options?.chargingStationId, 'ABL-EM4-SIM-02')
        return Promise.resolve({
          ...createMockChargingStationData('ABL-EM4-SIM-02').stationInfo,
          chargingStationId: 'ABL-EM4-SIM-02',
          hashId: 'ABL-EM4-SIM-02',
          templateName: 'abb.station-template',
        })
      },
      getState: () => ({ ...stoppedBootstrap.getState(), started: true }),
    })
    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])
    server.setChargingStationTemplates(['abb.station-template'])

    t.mock.method(
      globalThis,
      'fetch',
      (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        if (url === tokenUrl) {
          return Promise.resolve(
            new Response(JSON.stringify({ access_token: 'test-token', expires_in: 3600 }), {
              headers: { 'Content-Type': 'application/json' },
              status: 200,
            })
          )
        }
        const parsedUrl = new URL(url)
        if (
          [
            '/api/cpoapi/v1/charging_station_models',
            '/api/cpoapi/v1/charging-station-models',
            '/api/cpoapi/v1/models',
          ].includes(parsedUrl.pathname)
        ) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                data: [
                  {
                    attributes: {
                      manufacturer: 'ABL',
                      model: 'eM4 Single',
                    },
                    id: '7',
                  },
                ],
                links: { next: null },
              }),
              { headers: { 'Content-Type': 'application/json' }, status: 200 }
            )
          )
        }
        if (parsedUrl.pathname === '/api/cpoapi/v1/connector_types') {
          return Promise.resolve(
            new Response(JSON.stringify({ data: [{ type: 'IEC_62196_T2', uuid: 'type-2-uuid' }] }), {
              headers: { 'Content-Type': 'application/json' },
              status: 200,
            })
          )
        }
        if (init?.method == null) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                data: [{ attributes: { chargeBoxIdentity: 'ABL-EM4-SIM-01', modelId: 7 } }],
                links: { next: null },
              }),
              { headers: { 'Content-Type': 'application/json' }, status: 200 }
            )
          )
        }
        if (
          init?.method === 'POST' &&
          parsedUrl.pathname === '/api/cpoapi/v1/charging_stations/'
        ) {
          remoteCreatePayload = JSON.parse(init.body as string) as Record<string, unknown>
          return Promise.resolve(
            new Response(JSON.stringify({ id: 'station-uuid' }), {
              headers: { 'Content-Type': 'application/json' },
              status: 201,
            })
          )
        }
        if (
          init?.method === 'POST' &&
          parsedUrl.pathname === '/api/cpoapi/v1/charging_stations/station-uuid/connectors/'
        ) {
          return Promise.resolve(
            new Response(JSON.stringify({ id: 'connector-uuid' }), {
              headers: { 'Content-Type': 'application/json' },
              status: 201,
            })
          )
        }
        return Promise.resolve(new Response(null, { status: 404 }))
      }
    )

    const service = server.getUIService(ProtocolVersion['0.0.1'])
    try {
      const response = await service?.requestHandler(
        createProtocolRequest(TEST_UUID, ProcedureName.ADD_CHARGING_STATIONS, {
          cpoLocation: {
            city: 'Karlsruhe',
            country: 'DE',
            houseNumber: '30',
            latitude: 49.0134,
            longitude: 8.4044,
            name: 'HKA Campus',
            postalCode: '76133',
            street: 'Moltkestrasse',
          },
          numberOfStations: 1,
          template: 'abb.station-template',
        })
      )
      assert.strictEqual(response?.[1].status, ResponseStatus.SUCCESS)
      assert.deepStrictEqual(remoteCreatePayload, {
        address: {
          addressLine1: 'Moltkestrasse 30',
          addressLine2: 'HKA Campus',
          city: 'Karlsruhe',
          countryAlpha3: 'DEU',
          zip: '76133',
        },
        chargeBoxIdentity: 'ABL-EM4-SIM-02',
        companyUuid: '0398f7e2-cca7-4606-8799-f8146da8c214',
        geolocation: {
          latitude: 49.0134,
          longitude: 8.4044,
        },
        label: 'ABB Terra 53 02',
        modelId: 7,
        timeZone: 'Europe/Berlin',
      })
    } finally {
      service?.stop()
      for (const [key, value] of Object.entries({
        BE_CPO_API_URL: originalEnvironment.apiUrl,
        BE_CPO_CLIENT_ID: originalEnvironment.clientId,
        BE_CPO_CLIENT_SECRET: originalEnvironment.clientSecret,
        BE_CPO_TOKEN_URL: originalEnvironment.tokenUrl,
      })) {
        if (value == null) {
          Reflect.deleteProperty(env, key)
        } else {
          env[key] = value
        }
      }
    }
  })

  await it('should delete an additional ABL eM4 station remotely before deleting it locally', async t => {
    const apiUrl = 'https://example.test/api/cpoapi/v1'
    const tokenUrl = 'https://auth.example.test/token'
    const originalEnvironment = {
      apiUrl: env.BE_CPO_API_URL,
      clientId: env.BE_CPO_CLIENT_ID,
      clientSecret: env.BE_CPO_CLIENT_SECRET,
      tokenUrl: env.BE_CPO_TOKEN_URL,
    }
    env.BE_CPO_API_URL = apiUrl
    env.BE_CPO_CLIENT_ID = 'test-client'
    env.BE_CPO_CLIENT_SECRET = 'test-secret'
    env.BE_CPO_TOKEN_URL = tokenUrl

    const server = new TestableUIWebSocketServer(createMockUIServerConfiguration())
    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])
    const chargingStationData = createMockChargingStationData(TEST_HASH_ID)
    chargingStationData.stationInfo.chargingStationId = 'ABL-EM4-SIM-02'
    chargingStationData.stationInfo.templateName = 'abl-em4-additional'
    server.setChargingStationData(TEST_HASH_ID, chargingStationData)

    const deletedStationUuids: string[] = []
    t.mock.method(
      globalThis,
      'fetch',
      (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        if (url === tokenUrl) {
          return Promise.resolve(
            new Response(JSON.stringify({ access_token: 'test-token', expires_in: 3600 }), {
              headers: { 'Content-Type': 'application/json' },
              status: 200,
            })
          )
        }
        const parsedUrl = new URL(url)
        if (init?.method === 'DELETE') {
          deletedStationUuids.push(parsedUrl.pathname.split('/').at(-1) ?? '')
          return Promise.resolve(new Response(null, { status: 204 }))
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              data: [
                {
                  attributes: { chargeBoxIdentity: 'ABL-EM4-SIM-01', modelId: 7 },
                  id: 'reference-station-uuid',
                },
                {
                  attributes: { chargeBoxIdentity: 'ABL-EM4-SIM-02', modelId: 7 },
                  id: 'generated-station-uuid',
                },
              ],
              links: { next: null },
            }),
            { headers: { 'Content-Type': 'application/json' }, status: 200 }
          )
        )
      }
    )

    const service = server.getUIService(ProtocolVersion['0.0.1'])
    try {
      const response = await service?.requestHandler(
        createProtocolRequest(TEST_UUID, ProcedureName.DELETE_CHARGING_STATIONS, {
          hashIds: [TEST_HASH_ID],
        })
      )
      assert.strictEqual(response, undefined)
      assert.deepStrictEqual(deletedStationUuids, ['generated-station-uuid'])
    } finally {
      service?.stop()
      for (const [key, value] of Object.entries({
        BE_CPO_API_URL: originalEnvironment.apiUrl,
        BE_CPO_CLIENT_ID: originalEnvironment.clientId,
        BE_CPO_CLIENT_SECRET: originalEnvironment.clientSecret,
        BE_CPO_TOKEN_URL: originalEnvironment.tokenUrl,
      })) {
        if (value == null) {
          Reflect.deleteProperty(env, key)
        } else {
          env[key] = value
        }
      }
    }
  })

  await it('should delete generated non-ABL wallbox types remotely before deleting them locally', async t => {
    const apiUrl = 'https://example.test/api/cpoapi/v1'
    const tokenUrl = 'https://auth.example.test/token'
    const originalEnvironment = {
      apiUrl: env.BE_CPO_API_URL,
      clientId: env.BE_CPO_CLIENT_ID,
      clientSecret: env.BE_CPO_CLIENT_SECRET,
      tokenUrl: env.BE_CPO_TOKEN_URL,
    }
    env.BE_CPO_API_URL = apiUrl
    env.BE_CPO_CLIENT_ID = 'test-client'
    env.BE_CPO_CLIENT_SECRET = 'test-secret'
    env.BE_CPO_TOKEN_URL = tokenUrl

    const server = new TestableUIWebSocketServer(createMockUIServerConfiguration())
    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])
    const chargingStationData = createMockChargingStationData(TEST_HASH_ID)
    chargingStationData.stationInfo.chargingStationId = 'ABL-EM4-SIM-02'
    chargingStationData.stationInfo.templateName = 'abb.station-template'
    server.setChargingStationData(TEST_HASH_ID, chargingStationData)

    const deletedStationUuids: string[] = []
    t.mock.method(
      globalThis,
      'fetch',
      (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        if (url === tokenUrl) {
          return Promise.resolve(
            new Response(JSON.stringify({ access_token: 'test-token', expires_in: 3600 }), {
              headers: { 'Content-Type': 'application/json' },
              status: 200,
            })
          )
        }
        const parsedUrl = new URL(url)
        if (init?.method === 'DELETE') {
          deletedStationUuids.push(parsedUrl.pathname.split('/').at(-1) ?? '')
          return Promise.resolve(new Response(null, { status: 204 }))
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              data: [
                {
                  attributes: { chargeBoxIdentity: 'ABL-EM4-SIM-01', modelId: 7 },
                  id: 'reference-station-uuid',
                },
                {
                  attributes: { chargeBoxIdentity: 'ABL-EM4-SIM-02', modelId: 7 },
                  id: 'generated-abb-station-uuid',
                },
              ],
              links: { next: null },
            }),
            { headers: { 'Content-Type': 'application/json' }, status: 200 }
          )
        )
      }
    )

    const service = server.getUIService(ProtocolVersion['0.0.1'])
    try {
      const response = await service?.requestHandler(
        createProtocolRequest(TEST_UUID, ProcedureName.DELETE_CHARGING_STATIONS, {
          hashIds: [TEST_HASH_ID],
        })
      )
      assert.strictEqual(response, undefined)
      assert.deepStrictEqual(deletedStationUuids, ['generated-abb-station-uuid'])
    } finally {
      service?.stop()
      for (const [key, value] of Object.entries({
        BE_CPO_API_URL: originalEnvironment.apiUrl,
        BE_CPO_CLIENT_ID: originalEnvironment.clientId,
        BE_CPO_CLIENT_SECRET: originalEnvironment.clientSecret,
        BE_CPO_TOKEN_URL: originalEnvironment.tokenUrl,
      })) {
        if (value == null) {
          Reflect.deleteProperty(env, key)
        } else {
          env[key] = value
        }
      }
    }
  })

  await it('should initialize UI service successfully', () => {
    const config = createMockUIServerConfiguration()
    const server = new TestableUIWebSocketServer(config)

    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])

    const service = server.getUIService(ProtocolVersion['0.0.1'])

    assert.notStrictEqual(service, undefined)
    if (service != null) {
      service.stop()
    }
  })

  await it('should prevent duplicate service registrations', () => {
    const config = createMockUIServerConfiguration()
    const server = new TestableUIWebSocketServer(config)

    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])
    server.testRegisterProtocolVersionUIService(ProtocolVersion['0.0.1'])

    const uiServicesMap = Reflect.get(server, 'uiServices') as Map<unknown, unknown>

    assert.strictEqual(uiServicesMap.size, 1)

    const service = server.getUIService(ProtocolVersion['0.0.1'])
    if (service != null) {
      service.stop()
    }
  })
})
