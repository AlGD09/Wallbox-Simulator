// cspell:ignore ELEKEY
import assert from 'node:assert/strict'
import { env } from 'node:process'
import { describe, it } from 'node:test'

import {
  deleteElekeyChargingStation,
  getElekeyChargingStationCatalog,
  provisionElekeyChargingStation,
} from '../../../src/charging-station/ui-server/CPOProvisioningService.js'

const restoreEnvironmentValue = (key: string, value: string | undefined): void => {
  if (value == null) {
    Reflect.deleteProperty(env, key)
  } else {
    env[key] = value
  }
}

await describe('CPOProvisioningService', async () => {
  await it('should list and provision ELEKEY charging stations with the CPO API', async t => {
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

    const fetchMock = t.mock.method(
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
        assert.strictEqual(init?.headers instanceof Headers, false)
        const headers = init?.headers as Record<string, string>
        assert.strictEqual(headers.Authorization, 'Bearer test-token')
        const parsedUrl = new URL(url)
        if (parsedUrl.pathname === '/api/cpoapi/v1/connector_types') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                data: [
                  {
                    attributes: { label: 'Type 2', socket: 'IEC 62196-2' },
                    type: 'IEC_62196_T2',
                    uuid: 'type-2-uuid',
                  },
                ],
              }),
              { headers: { 'Content-Type': 'application/json' }, status: 200 }
            )
          )
        }
        if (init?.method == null) {
          if (parsedUrl.searchParams.get('page[limit]') == null) {
            assert.strictEqual(
              parsedUrl.pathname,
              '/api/cpoapi/v1/charging_stations/existing-station-uuid'
            )
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  data: {
                    attributes: { chargeBoxIdentity: 'ABL-EM4-SIM-01' },
                    id: 'existing-station-uuid',
                    relationships: { model: { data: { id: '7', type: 'models' } } },
                    type: 'charging_stations',
                  },
                }),
                {
                  headers: { 'Content-Type': 'application/json' },
                  status: 200,
                }
              )
            )
          }
          assert.strictEqual(parsedUrl.pathname, '/api/cpoapi/v1/charging_stations/')
          assert.strictEqual(parsedUrl.searchParams.get('page[limit]'), '100')
          return Promise.resolve(
            new Response(
              JSON.stringify({
                data: [
                  {
                    attributes: { chargeBoxIdentity: 'ABL-EM4-SIM-01' },
                    id: 'existing-station-uuid',
                    type: 'charging_stations',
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
        if (
          init?.method === 'DELETE' &&
          parsedUrl.pathname === '/api/cpoapi/v1/charging_stations/station-uuid'
        ) {
          return Promise.resolve(new Response(null, { status: 204 }))
        }
        if (
          parsedUrl.pathname ===
          '/api/cpoapi/v1/charging_stations/station-uuid/connectors/'
        ) {
          assert.deepStrictEqual(JSON.parse(init?.body as string), {
            connectorType: 'type-2-uuid',
            label: 'Connector 1',
            ocppId: 1,
          })
          return Promise.resolve(
            new Response(JSON.stringify({ id: 'connector-uuid' }), {
              headers: { 'Content-Type': 'application/json' },
              status: 201,
            })
          )
        }
        assert.strictEqual(parsedUrl.pathname, '/api/cpoapi/v1/charging_stations/')
        assert.deepStrictEqual(JSON.parse(init?.body as string), {
          chargeBoxIdentity: 'ABL-EM4-SIM-02',
          companyUuid: '0398f7e2-cca7-4606-8799-f8146da8c214',
          label: 'ABL-EM4-SIM-02',
          modelId: 7,
          timeZone: 'Europe/Berlin',
        })
        return Promise.resolve(
          new Response(JSON.stringify({ id: 'station-uuid' }), {
            headers: { 'Content-Type': 'application/json' },
            status: 201,
          })
        )
      }
    )

    try {
      const catalog = await getElekeyChargingStationCatalog()
      assert.deepStrictEqual(catalog.identities, new Set(['ABL-EM4-SIM-01']))
      assert.strictEqual(catalog.modelId, 7)
      await provisionElekeyChargingStation({
        chargeBoxIdentity: 'ABL-EM4-SIM-02',
        label: 'ABL-EM4-SIM-02',
        modelId: catalog.modelId,
      })
      await deleteElekeyChargingStation('station-uuid', 'ABL-EM4-SIM-02')
      assert.strictEqual(fetchMock.mock.callCount(), 7)
    } finally {
      restoreEnvironmentValue('BE_CPO_API_URL', originalEnvironment.apiUrl)
      restoreEnvironmentValue('BE_CPO_CLIENT_ID', originalEnvironment.clientId)
      restoreEnvironmentValue('BE_CPO_CLIENT_SECRET', originalEnvironment.clientSecret)
      restoreEnvironmentValue('BE_CPO_TOKEN_URL', originalEnvironment.tokenUrl)
    }
  })

  await it('should remove a newly created station when connector creation fails', async t => {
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

    const calls: string[] = []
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
        const pathname = new URL(url).pathname
        if (pathname === '/api/cpoapi/v1/connector_types') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                data: [{ type: 'IEC_62196_T2', uuid: 'type-2-uuid' }],
              }),
              { headers: { 'Content-Type': 'application/json' }, status: 200 }
            )
          )
        }
        const call = `${init?.method ?? 'GET'} ${pathname}`
        calls.push(call)
        if (call === 'POST /api/cpoapi/v1/charging_stations/') {
          return Promise.resolve(
            new Response(JSON.stringify({ data: { id: 'station-to-rollback' } }), {
              headers: { 'Content-Type': 'application/json' },
              status: 201,
            })
          )
        }
        if (
          call ===
          'POST /api/cpoapi/v1/charging_stations/station-to-rollback/connectors/'
        ) {
          return Promise.resolve(new Response('invalid connector', { status: 400 }))
        }
        if (call === 'DELETE /api/cpoapi/v1/charging_stations/station-to-rollback') {
          return Promise.resolve(new Response(null, { status: 204 }))
        }
        return Promise.resolve(new Response(null, { status: 404 }))
      }
    )

    try {
      await assert.rejects(
        provisionElekeyChargingStation({
          chargeBoxIdentity: 'ABL-EM4-SIM-02',
          label: 'ABL-EM4-SIM-02',
          modelId: 7,
        }),
        /CPO connector creation failed \(400\): invalid connector/
      )
      assert.deepStrictEqual(calls, [
        'POST /api/cpoapi/v1/charging_stations/',
        'POST /api/cpoapi/v1/charging_stations/station-to-rollback/connectors/',
        'DELETE /api/cpoapi/v1/charging_stations/station-to-rollback',
      ])
    } finally {
      restoreEnvironmentValue('BE_CPO_API_URL', originalEnvironment.apiUrl)
      restoreEnvironmentValue('BE_CPO_CLIENT_ID', originalEnvironment.clientId)
      restoreEnvironmentValue('BE_CPO_CLIENT_SECRET', originalEnvironment.clientSecret)
      restoreEnvironmentValue('BE_CPO_TOKEN_URL', originalEnvironment.tokenUrl)
    }
  })
})
