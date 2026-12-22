import { describe, it, expect } from 'vitest';
import { productShippingDetails } from '@/components/seo/JsonLd';

const delivery = { insideDhaka: 60, suburbDhaka: 100, outsideDhaka: 130, freeDeliveryMinAmount: 3000 };

describe('productShippingDetails', () => {
  it('is left out while delivery charges are unknown', () => {
    expect(productShippingDetails(500, 'BDT')).toBeUndefined();
  });

  it('uses the outside-Dhaka rate below the free-delivery threshold', () => {
    expect(productShippingDetails(2999, 'BDT', delivery)?.shippingRate.value).toBe(130);
  });

  it('is free at or above the threshold, and never free without one', () => {
    expect(productShippingDetails(3000, 'BDT', delivery)?.shippingRate.value).toBe(0);
    expect(productShippingDetails(9999, 'BDT', { insideDhaka: 60, suburbDhaka: 100, outsideDhaka: 130 })?.shippingRate.value).toBe(130);
  });
});
