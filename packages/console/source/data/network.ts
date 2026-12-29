import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { NetworkConnectivity } from '@common/schemas'
import { networkApi } from '@/api/runtime'
import { unwrap } from '@/api/unwrap'

export const networkKeys = { status: ['network-status'] as const }

/**
 * 浏览器只能可靠地告诉我们「明确离线」这一种情况；`navigator.onLine === true`
 * 不代表公网可达，因此其余情况都保持 `unknown`，绝不猜成离线。
 */
function browserFallback(): NetworkConnectivity {
  return typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'unknown'
}

/**
 * 侧栏运行状态使用的网络可达性。
 *
 * 在线时低频复查，离线后提高频率以便尽快恢复；浏览器自身的 online/offline 事件
 * 会立即触发一次重查。查询失败或宿主未注入状态解析器时保持 `unknown`，避免把
 * 一次接口故障误报成断网。
 */
export function useNetworkStatus(): NetworkConnectivity {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: networkKeys.status,
    queryFn: async (): Promise<NetworkConnectivity> => {
      if (browserFallback() === 'offline') return 'offline'
      try {
        return (await unwrap(networkApi.status())).connectivity
      } catch {
        return browserFallback()
      }
    },
    refetchInterval: activeQuery => (activeQuery.state.data === 'offline' ? 5_000 : 15_000),
    staleTime: 5_000,
    retry: false,
  })

  useEffect(() => {
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: networkKeys.status })
    }
    window.addEventListener('online', refresh)
    window.addEventListener('offline', refresh)
    return () => {
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', refresh)
    }
  }, [queryClient])

  return query.data ?? browserFallback()
}
