Shared static image assets used by `login-resources` and `onboard-resources`.

Consumers import by subpath, resolved by the bundler (svelte-loader / url-loader):

```ts
import loginBack from '@hcengineering/auth-assets/images/login_back.avif'
import loginBack2x from '@hcengineering/auth-assets/images/login_back_2x.avif'
import loginBackWebp from '@hcengineering/auth-assets/images/login_back.webp'
import loginBack2xWebp from '@hcengineering/auth-assets/images/login_back_2x.webp'
```

PNG fallbacks were removed as part of the Phase 1 prune: AVIF is at ~96% browser support (caniuse, 2026) and WebP at ~98%, so the WebP `<source>` is a safe terminal fallback in a `<picture>` element.
