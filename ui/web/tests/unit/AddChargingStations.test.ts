/**
 * @file Tests for AddChargingStations component
 * @description Unit tests for add stations form — template selection, submission, and navigation.
 */
import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, type Mock, vi } from 'vitest'
import { ref } from 'vue'

import AddChargingStations from '@/components/actions/AddChargingStations.vue'
import { templatesKey, uiClientKey } from '@/composables'

import { toastMock } from '../setup'
import { ButtonStub, createMockUIClient, type MockUIClient } from './helpers'

let mockRouter: { push: Mock }

vi.mock('vue-router', () => ({
  useRouter: () => ({
    push: (...args: unknown[]) => {
      mockRouter.push(...args)
    },
  }),
}))

describe('AddChargingStations', () => {
  let mockClient: MockUIClient

  /**
   * Mounts AddChargingStations with mock UIClient, router, and templates.
   * @returns Mounted component wrapper
   */
  function mountComponent() {
    mockClient = createMockUIClient()
    mockRouter = { push: vi.fn() }
    return mount(AddChargingStations, {
      global: {
        config: {
          globalProperties: {
            $router: mockRouter,
            $toast: toastMock,
          } as never,
        },
        provide: {
          [templatesKey as symbol]: ref([
            'abl-em4-additional',
            'abb.station-template',
            'chargex.station-template',
            'keba.station-template',
            'schneider.station-template',
            'siemens.station-template',
          ]),
          [uiClientKey as symbol]: mockClient,
        },
        stubs: {
          Button: ButtonStub,
        },
      },
    })
  }

  it('should render wallbox type select dropdown', () => {
    const wrapper = mountComponent()
    expect(wrapper.find('select').exists()).toBe(true)
  })

  it('should render wallbox type options from $templates', () => {
    const wrapper = mountComponent()
    const options = wrapper.findAll('option')
    expect(options.some(o => o.text().includes('ABL eM4 Single'))).toBe(true)
    expect(options.some(o => o.text().includes('ABB Terra 53'))).toBe(true)
  })

  it('should render number of stations input', () => {
    const wrapper = mountComponent()
    expect(wrapper.find('#number-of-stations').exists()).toBe(true)
  })

  it('should close the add charging stations tab with the arrow button', async () => {
    const wrapper = mountComponent()
    localStorage.setItem('shared-toggle-button-add-charging-stations', 'true')
    await wrapper.find('[aria-label="Close Add Charging Stations"]').trigger('click')
    await flushPromises()

    expect(localStorage.getItem('shared-toggle-button-add-charging-stations')).toBeNull()
    expect(mockRouter.push).toHaveBeenCalledWith({ name: 'charging-stations' })
  })

  it('should add additional ABL eM4 stations through the wallbox type selection', async () => {
    const wrapper = mountComponent()
    await wrapper.find('select').setValue('abl-em4-additional')
    await wrapper.find('#number-of-stations').setValue('2')
    await wrapper.find('#action-button').trigger('click')
    await flushPromises()

    expect(mockClient.addChargingStations).toHaveBeenCalledWith('abl-em4-additional', 2)
  })

  it('should send optional wallbox location from address fields', async () => {
    const wrapper = mountComponent()
    await wrapper.find('select').setValue('abb.station-template')
    await wrapper.find('#location-name').setValue('Nordpark Depot')
    await wrapper.find('#location-street').setValue('Lindenweg')
    await wrapper.find('#location-house-number').setValue('14')
    await wrapper.find('#location-postal-code').setValue('30159')
    await wrapper.find('#location-city').setValue('Hannover')
    await wrapper.find('#location-country').setValue('de')
    await wrapper.find('#location-latitude').setValue('52.3759')
    await wrapper.find('#location-longitude').setValue('9.7320')
    await wrapper.find('#action-button').trigger('click')
    await flushPromises()

    expect(mockClient.addChargingStations).toHaveBeenCalledWith(
      'abb.station-template',
      1,
      undefined,
      {
        city: 'Hannover',
        country: 'DEU',
        houseNumber: '14',
        latitude: 52.3759,
        longitude: 9.732,
        name: 'Nordpark Depot',
        postalCode: '30159',
        street: 'Lindenweg',
      }
    )
  })

  it('should call addChargingStations on button click', async () => {
    const wrapper = mountComponent()
    await wrapper.find('select').setValue('abb.station-template')
    await wrapper.find('#action-button').trigger('click')
    await flushPromises()
    expect(mockClient.addChargingStations).toHaveBeenCalled()
  })

  it('should navigate to charging-stations on success', async () => {
    const wrapper = mountComponent()
    await wrapper.find('select').setValue('abb.station-template')
    await wrapper.find('#action-button').trigger('click')
    await flushPromises()
    expect(mockRouter.push).toHaveBeenCalledWith({ name: 'charging-stations' })
  })

  it('should show error toast on failure', async () => {
    const wrapper = mountComponent()
    mockClient.addChargingStations = vi.fn().mockRejectedValue(new Error('Network error'))
    await wrapper.find('select').setValue('abb.station-template')
    await wrapper.find('#action-button').trigger('click')
    await flushPromises()
    expect(toastMock.error).toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').text()).toContain('Error at adding charging stations')
  })

  it('should not render template option overrides', () => {
    const wrapper = mountComponent()
    expect(wrapper.find('#supervision-url').exists()).toBe(false)
    expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('Template options overrides')
  })
})
