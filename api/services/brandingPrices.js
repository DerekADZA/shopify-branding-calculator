import { describe, it, expect, beforeEach, vi } from 'vitest'

// 1) Create mock references before importing
const fsMocks = {
  readFile: vi.fn(),
  writeFile: vi.fn(),
  stat: vi.fn(),
  mkdir: vi.fn(),
}

const amrodMocks = {
  amrodBrandingService: { 
    getToken: vi.fn().mockResolvedValue('FAKE_TOKEN') 
  }
}

// 2) Set up mocks
vi.mock('fs/promises', () => fsMocks)
vi.mock('./amrodBrandingService.js', () => amrodMocks)

// 3) Import module under test after mocks
import {
  calculatePrice,
  buildCatalog,
  getBrandingPrices,
  syncBrandingPrices,
  getSyncStatus,
} from './brandingPrices.js'

// Mock fetch globally
global.fetch = vi.fn()

describe('pricing helpers', () => {
  it('buildCatalog transforms vendorList correctly', () => {
    const raw = [
      {
        brandingCode: 'FOO',
        brandingMethod: 'FooBar',
        data: [{
          minQuantity: 5,
          maxQuantity: 10,
          numberOfColours: 2,
          printCode: 'FOO-1',
          setup: 100,
          price: 9.5,
        }]
      }
    ]

    const cat = buildCatalog(raw)
    expect(cat).toEqual([{
      methodCode: 'FOO',
      methodName: 'FooBar',
      brackets: [{
        min: 5,
        max: 10,
        colours: 2,
        printCode: 'FOO-1',
        setup: 100,
        unit: 9.5,
      }]
    }])
  })

  it('calculatePrice returns null when methodCode not found', () => {
    expect(calculatePrice({ vendor: [], methodCode: 'XXX', qty: 10 })).toBeNull()
  })

  it('calculatePrice finds correct tier and includes setup', () => {
    const vendor = [{
      brandingCode: 'X',
      brandingMethod: 'XMethod',
      data: [{
        printCode: 'X-1',
        minQuantity: 1,
        maxQuantity: 100,
        numberOfColours: -1,
        setup: 5,
        price: 2,
      }]
    }]

    const result = calculatePrice({ vendor, methodCode: 'X', qty: 10 })
    expect(result).toMatchObject({
      ok: true,
      currency: 'ZAR',
      qty: 10,
      total: 25, // 10*2 + setup 5
      lines: [
        { type: 'branding', label: 'XMethod (X)', qty: 10, unit: 2, total: 20 },
        { type: 'setup', label: 'Setup', total: 5 },
      ]
    })
  })
})

describe('cache & sync logic', () => {
  beforeEach(() => {
    // Reset all mocks
    vi.clearAllMocks()
  })

  it('getBrandingPrices() -> fetchAll + writes cache/meta when no fresh cache', async () => {
    // No cache on disk
    fsMocks.stat.mockRejectedValue(new Error('not found'))
    
    // Mock Amrod response
    global.fetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([{ brandingCode: 'A', data: [] }])
    })

    const all = await getBrandingPrices(false)
    expect(all).toHaveLength(1)
    
    // Check writeFile was called twice (cache + meta)
    expect(fsMocks.writeFile).toHaveBeenCalledTimes(2)
  })

  it('syncBrandingPrices(forceFull) does a full sync', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([{ brandingCode: 'B', data: [] }])
    })
    
    const status = await syncBrandingPrices({ forceFull: true })
    expect(status).toEqual({ mode: 'full', count: 1 })
  })

  it('getSyncStatus returns meta + cache length', async () => {
    // Mock readFile to return meta first, then cache
    fsMocks.readFile
      .mockResolvedValueOnce(JSON.stringify({ 
        lastFullSyncISO: '2025-01-01', 
        lastUpdatedSyncISO: '2025-01-02', 
        countAtLastFull: 10 
      }))
      .mockResolvedValueOnce(JSON.stringify([1, 2, 3]))

    const status = await getSyncStatus()
    expect(status).toMatchObject({
      count: 3,
      lastFullSyncISO: '2025-01-01',
      lastUpdatedSyncISO: '2025-01-02',
      countAtLastFull: 10,
    })
  })
})