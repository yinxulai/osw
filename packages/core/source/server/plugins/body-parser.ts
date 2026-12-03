import { definePlugin } from '@taicode/common-server'
import { AppError } from '@server/errors'

/**
 * 请求体解析：与旧管理端口逐字一致。
 *
 * - 空正文是 `{}`（大量接口的入参全是可选项，调用方本来就不带正文）；
 * - 非法 JSON 是 `INVALID_JSON`；
 * - 不设大小上限（回环 + 凭证之后，拦「导入大配置包」只会误伤）。
 *
 * 这里接管 `*` 而不是只接管 `application/json`：旧网关不看 `Content-Type`，只把原文当
 * JSON 解析；保留这一行为，第三方脚本与 `curl` 不必先补一个头。
 */
export const bodyParserPlugin = definePlugin({
  name: 'body-parser',
  setup(app) {
    app.removeAllContentTypeParsers()
    app.addContentTypeParser('*', { parseAs: 'string' }, (_request, payload, done) => {
      const raw = typeof payload === 'string' ? payload : payload.toString('utf8')
      if (raw.length === 0) {
        done(null, {})
        return
      }
      try {
        done(null, JSON.parse(raw))
      } catch (error) {
        done(new AppError('INVALID_JSON', 400, 'Request body is not valid JSON', { cause: error }))
      }
    })
    // 没有正文时 Fastify 不会调用上面的解析器：补成 `{}`，与旧 `parseJsonBody` 对齐。
    app.addHook('preValidation', async (request) => {
      if (request.body === undefined) request.body = {}
    })
  },
})
