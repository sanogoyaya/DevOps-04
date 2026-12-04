# JWT contract (shared by every service)

The Account service issues the tokens. Every other service only **verifies** them.

| Item | Value |
|---|---|
| Algorithm | `HS256` |
| Secret | environment variable **`JWT_SECRET`** (same value in every service; at least 32 characters) |
| Header sent by clients | `Authorization: Bearer <token>` |
| Lifetime | 1 hour (`JWT_EXPIRES_IN`, default `1h`) |

## Claims

| Claim | Type | Meaning |
|---|---|---|
| `sub` | string (UUID) | User id in the Account service |
| `role` | `"driver"` \| `"owner"` | What the user may do |
| `iat` | number | Issued at (Unix seconds) |
| `exp` | number | Expires at (Unix seconds) |

Example payload:

```json
{ "role": "owner", "sub": "3f1c2a8e-6b1d-4c1e-9d55-2a7c0f0b9e11", "iat": 1764835200, "exp": 1764838800 }
```

## Where the secret lives

| Environment | Location |
|---|---|
| Local, Docker Compose | `infra/.env` → `JWT_SECRET=...` (git-ignored; template in `infra/.env.example`) |
| Local, `npm run dev` / Flask | `services/<name>/.env` |
| Staging / prod | Kubernetes Secret `jwt`, key `secret`, in each namespace (created by Member 3) |
| CI | not needed (tests use their own throw-away secret) |

Never commit a real secret. Generate one with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
```

## Two ways to know who is calling

1. **Behind the gateway (recommended):** the gateway has already checked the token and adds
   `X-User-Id` and `X-User-Role` headers. Read them directly.
2. **Verify it yourself** (direct calls, tests, defence in depth):

Node.js (`jsonwebtoken`):

```js
const jwt = require('jsonwebtoken');
const claims = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
// claims.sub, claims.role
```

Python (`PyJWT`):

```python
import os, jwt
claims = jwt.decode(token, os.environ["JWT_SECRET"], algorithms=["HS256"])
# claims["sub"], claims["role"]
```

Always pin the algorithm (`HS256`) when verifying.

## Getting a token for testing

```bash
curl -s -X POST http://localhost:8080/api/accounts/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"phone":"+237670000001","password":"secret-pass-123","role":"owner","fullName":"Test Owner"}'

curl -s -X POST http://localhost:8080/api/accounts/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"phone":"+237670000001","password":"secret-pass-123"}'
# -> { "token": "eyJ...", "tokenType": "Bearer", ... }
```
