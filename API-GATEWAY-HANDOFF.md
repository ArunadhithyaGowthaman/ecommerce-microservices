# API Gateway: Request-Flow Handoff

This handoff records the gateway's current implementation so it can be used as evidence when learning how requests flow through it. It describes the inspected code; it is not an architecture proposal.

## 1. Project structure

| File | Responsibility |
|---|---|
| [`api-gateway/server.js`](./api-gateway/server.js) | Loads environment configuration, initializes Express, registers middleware and routes, and starts the server. |
| [`api-gateway/src/routes/auth.routes.js`](./api-gateway/src/routes/auth.routes.js) | Public registration and login routes, with request validation. |
| [`api-gateway/src/routes/inventory.routes.js`](./api-gateway/src/routes/inventory.routes.js) | Public inventory routes that call the inventory service with Axios. |
| [`api-gateway/src/routes/order.routes.js`](./api-gateway/src/routes/order.routes.js) | Order routes; each route requires authentication. Some use the proxy controller and others call Axios directly. |
| [`api-gateway/src/routes/notification.routes.js`](./api-gateway/src/routes/notification.routes.js) | Authenticated notification route. |
| [`api-gateway/src/controllers/auth.controller.js`](./api-gateway/src/controllers/auth.controller.js) | In-memory user store, password hashing/comparison, and JWT creation. |
| [`api-gateway/src/controllers/proxy.controller.js`](./api-gateway/src/controllers/proxy.controller.js) | Axios calls for order and notification requests, plus a generic proxy helper. |
| [`api-gateway/src/middleware/auth.js`](./api-gateway/src/middleware/auth.js) | Verifies Bearer JWTs and assigns decoded claims to `req.user`. |
| [`api-gateway/src/middleware/validation.js`](./api-gateway/src/middleware/validation.js) | Registration and login body validation. |
| [`api-gateway/src/middleware/errorHandler.js`](./api-gateway/src/middleware/errorHandler.js) | Logs forwarded errors and serializes downstream or application errors. |
| [`api-gateway/.env.example`](./api-gateway/.env.example) | Names the gateway's environment variables; values are intentionally not reproduced here. |
| [`api-gateway/Dockerfile`](./api-gateway/Dockerfile) | Installs production dependencies, exposes container port 3000, and runs `server.js`. |
| [`docker-compose.yml`](./docker-compose.yml) | Configures service URLs, ports, and the shared Docker network. |

`api-gateway/src/config/` exists but contains no files. The gateway loads environment variables in `server.js` with `dotenv`; no separate gateway config module was found.

## 2. Startup flow

In [`api-gateway/server.js`](./api-gateway/server.js):

1. `require('dotenv').config()` loads environment configuration.
2. `express()` creates the app. The listening port is `process.env.PORT || 3000`.
3. Global middleware is registered in order: `cors()`, then `express.json()`.
4. `GET /health` and `GET /api/docs` are registered.
5. Routers are mounted: `/api/auth`, `/api/inventory`, `/api/orders`, `/api/notifications`.
6. A not-found handler returns status 404 for unmatched requests.
7. `errorHandler` is registered after the not-found handler.
8. `start()` awaits `seedDemoUser()` before calling `app.listen(PORT, ...)`.

The Dockerfile runs `node server.js` and exposes port 3000. Compose maps host port 3010 to container port 3000.

## 3. Endpoint map

| Method and complete path | Route handler / middleware | Auth |
|---|---|---|
| `GET /health` | Inline handler in `server.js` | Public |
| `GET /api/docs` | Inline handler in `server.js` | Public |
| `POST /api/auth/register` | `registerValidation` → inline async handler → `authController.register` | Public |
| `POST /api/auth/login` | `loginValidation` → inline async handler → `authController.login` | Public |
| `GET /api/inventory/products` | Inline async handler in `inventory.routes.js`; Axios GET | Public |
| `GET /api/inventory/products/:productId` | Inline async handler; Axios GET | Public |
| `GET /api/inventory/check/:productId` | Inline async handler; Axios GET with `req.query` as params | Public |
| `POST /api/orders` | `authenticate` → `proxy.createOrder` | Required |
| `GET /api/orders/my-orders` | `authenticate` → `proxy.getUserOrders` | Required |
| `GET /api/orders/:id` | `authenticate` → inline async handler; Axios GET | Required |
| `PUT /api/orders/:id/cancel` | `authenticate` → `proxy.cancelOrder` | Required |
| `PUT /api/orders/:id/status` | `authenticate` → inline async handler; Axios PUT with `req.body` | Required |
| `GET /api/notifications/my-notifications` | `authenticate` → `proxy.getUserNotifications` | Required |

The docs endpoint lists fewer order operations than the routes actually define: it omits `PUT /api/orders/:id/status`.

## 4. Authentication flow

`auth.controller.js` keeps users in a process-local `Map`. Startup calls `seedDemoUser()`, which hashes the demo account's password before storing it. Registration hashes the supplied password, creates a user ID, stores the user, and returns a user summary and token. Login looks up the email, compares the submitted password using `bcrypt.compare`, then returns the user summary and token. The user map is in memory; no persistent user store is used by these gateway functions.

`generateToken(user)` signs claims containing `userId`, `email`, and `name` using `process.env.JWT_SECRET`. Expiry comes from `JWT_EXPIRES_IN`, defaulting to `24h`.

`authenticate(req, res, next)` requires an `Authorization` header beginning with `Bearer `. Missing/malformed authorization returns 401 with a “No token provided” message. It verifies the token with `JWT_SECRET`; success sets `req.user` to the decoded claims and calls `next()`. Verification failure returns 401 with an “Invalid or expired token” message. The middleware is attached to every order route and the notification route; it is not attached to inventory or auth routes.

## 5. Proxy flow

`proxy.controller.js` reads service base URLs from environment variables, falling back to localhost ports for order (3001), payment (3002), inventory (3003), and notification (3004).

- `createOrder` adds `req.user.userId` to `req.body`, POSTs it to the order service's `/api/orders`, and forwards the downstream status and JSON body.
- `getUserOrders` GETs `/api/orders/user/:userId` on the order service and returns the body as JSON.
- `cancelOrder` PUTs `{ userId }` to `/api/orders/:id/cancel` and returns the response body as JSON.
- `getUserNotifications` GETs `/api/notifications/user/:userId` and returns the response body as JSON.
- Inventory route handlers call Axios directly using `proxy.INVENTORY_URL`; product checks forward query parameters.
- The order-by-ID and order-status route handlers also call Axios directly using `proxy.ORDER_URL`. The status route forwards `req.body`.

The generic `proxyRequest(baseUrl, req, res, next)` builds a target URL from `req.originalUrl`, and configures Axios with the incoming HTTP method, body, query parameters, and a JSON content-type header. It is exported but no inspected route calls it. The actual handlers use individually constructed Axios calls; they do not generically forward incoming headers. In particular, authenticated identity is sent as `userId` in the relevant order/notification calls rather than forwarding the incoming Authorization header.

When an Axios call fails, the handlers call `next(error)`. `errorHandler` logs the error message. If Axios supplied `err.response`, it returns that downstream status and body; otherwise it returns `err.statusCode || 500` and a JSON error message. Auth and validation middleware can respond directly without reaching this handler.

## 6. Supporting middleware

- `cors()` and `express.json()` are global and run before the route handlers.
- `registerValidation` checks that `name` is non-empty, `email` is valid, and `password` has at least six characters.
- `loginValidation` checks that `email` is valid and `password` is non-empty.
- `validate` returns status 400 with `validationResult(req).array()` when validation fails; otherwise it calls `next()`.
- Route handlers that catch errors pass them to `next(error)`. The app's final `errorHandler` formats those forwarded errors.
- Unmatched requests get the 404 response before the error middleware.

## 7. Four request traces

### 7.1 Public authentication: `POST /api/auth/login`

Incoming request → `cors()` and `express.json()` (`server.js`) → `/api/auth` router (`server.js`) → `router.post('/login', loginValidation, ...)` (`auth.routes.js`) → `loginValidation` (`validation.js`) → `authController.login(req.body)` (`auth.controller.js`) → in-memory lookup and `bcrypt.compare` → `generateToken` → route returns `{ success: true, data: result }`.

Validation failure responds directly with 400. Login/controller errors are passed to `next(error)` and reach `errorHandler`.

### 7.2 Inventory: `GET /api/inventory/products`

There is **no authenticated inventory endpoint** in the inspected gateway code: the inventory router attaches no `authenticate` middleware. The actual flow is public:

Incoming request → global middleware (`server.js`) → `/api/inventory` router → `router.get('/products', ...)` (`inventory.routes.js`) → Axios GET to `${INVENTORY_URL}/api/inventory/products` → `res.json(response.data)`.

The other two inventory endpoints follow their corresponding handlers; the stock-check handler also passes `req.query` as Axios `params`. No gateway auth step can be traced for inventory.

### 7.3 Authenticated order: `POST /api/orders`

Incoming request → global middleware (`server.js`) → `/api/orders` router → `router.post('/', authenticate, proxy.createOrder)` (`order.routes.js`) → `authenticate` verifies Bearer JWT and sets `req.user` (`auth.js`) → `proxy.createOrder` adds `req.user.userId` to the body (`proxy.controller.js`) → Axios POST to `${ORDER_URL}/api/orders` → downstream status/body returned to the client.

Authentication failure returns 401 directly. A downstream Axios error is passed to `errorHandler`.

### 7.4 Notification: `GET /api/notifications/my-notifications`

Incoming request → global middleware (`server.js`) → `/api/notifications` router → `router.get('/my-notifications', authenticate, proxy.getUserNotifications)` (`notification.routes.js`) → `authenticate` verifies token and sets `req.user` (`auth.js`) → `proxy.getUserNotifications` → Axios GET to `${NOTIFICATION_URL}/api/notifications/user/${req.user.userId}` → downstream body returned via `res.json`.

## 8. Configuration

Environment variable names used or documented by the gateway:

- `PORT` — gateway listen port; defaults to 3000 in `server.js`.
- `JWT_SECRET` — JWT signing and verification key; value intentionally omitted.
- `JWT_EXPIRES_IN` — JWT lifetime; the controller defaults to `24h`.
- `ORDER_SERVICE_URL`, `PAYMENT_SERVICE_URL`, `INVENTORY_SERVICE_URL`, `NOTIFICATION_SERVICE_URL` — downstream service base URLs; controller fallbacks use localhost ports 3001–3004.
- `NODE_ENV` — listed in `.env.example`; no gateway behavior based on it was observed in the inspected files.

Compose places the gateway and downstream services on `ecommerce-network`, configures service-name URLs, and maps host `3010` to gateway container port `3000`. This is Docker configuration only; no containers were started or changed for this inspection.

`PAYMENT_SERVICE_URL` and `PAYMENT_URL` are configured/exported by the gateway proxy controller, but no gateway route or proxy-controller method inspected here makes a payment-service request.

## 9. Code evidence

### App setup and registration — `api-gateway/server.js:1-16, 54-71`

```js
require('dotenv').config();
const express = require('express');
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
```

```js
app.use('/api/auth', authRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/notifications', notificationRoutes);

app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});
app.use(errorHandler);

const start = async () => {
  await seedDemoUser();
  app.listen(PORT, () => { /* startup logging */ });
};
start();
```

### Login and token generation — `api-gateway/src/controllers/auth.controller.js:33-52`

```js
const login = async ({ email, password }) => {
  const user = users.get(email);
  if (!user) {
    throw Object.assign(new Error('Invalid email or password'), { statusCode: 401 });
  }
  const isMatch = await bcrypt.compare(password, user.password);
  if (!isMatch) {
    throw Object.assign(new Error('Invalid email or password'), { statusCode: 401 });
  }
  const token = generateToken(user);
  return { user: { userId: user.userId, name: user.name, email: user.email }, token };
};

const generateToken = (user) => jwt.sign(
  { userId: user.userId, email: user.email, name: user.name },
  process.env.JWT_SECRET,
  { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
);
```

### Authentication middleware — `api-gateway/src/middleware/auth.js:3-19`

```js
const authHeader = req.headers.authorization;
if (!authHeader || !authHeader.startsWith('Bearer ')) {
  return res.status(401).json({ success: false, message: 'Access denied. No token provided.' });
}

try {
  const decoded = jwt.verify(authHeader.split(' ')[1], process.env.JWT_SECRET);
  req.user = decoded;
  next();
} catch (error) {
  return res.status(401).json({ success: false, message: 'Invalid or expired token.' });
}
```

### Order forwarding — `api-gateway/src/controllers/proxy.controller.js:26-34`

```js
const createOrder = async (req, res, next) => {
  try {
    req.body.userId = req.user.userId;
    const response = await axios.post(`${ORDER_URL}/api/orders`, req.body);
    res.status(response.status).json(response.data);
  } catch (error) {
    next(error);
  }
};
```

### Error response — `api-gateway/src/middleware/errorHandler.js:1-14`

```js
if (err.response) {
  return res.status(err.response.status).json(err.response.data);
}

res.status(err.statusCode || 500).json({
  success: false,
  message: err.message || 'Internal Server Error'
});
```
