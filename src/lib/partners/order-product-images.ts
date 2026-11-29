//src/lib/partners/order-product-images.ts: Used in online orders flow for displaying item images
import type { SupabaseClient } from '@supabase/supabase-js'

export async function getOrderProductImages(
  supabase: SupabaseClient,
  storeId: string,
  productIds: readonly string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(productIds)]
  if (ids.length === 0) return new Map()

  const { data, error } = await supabase
    .from('products')
    .select('id, image_url')
    .eq('store_id', storeId)
    .in('id', ids)

  if (error) {
    console.error('Partner order product images could not be loaded', error)
    return new Map()
  }

  const images = new Map<string, string>()

  for (const product of data ?? []) {
    if (typeof product.image_url !== 'string') continue

    try {
      const url = new URL(product.image_url)
      if (url.protocol === 'https:' && !url.username && !url.password) {
        images.set(product.id, url.href)
      }
    } catch {
      // The item still renders with its package placeholder.
    }
  }

  return images
}