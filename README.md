# Bechem United FC - Backend

Backend API for the [Bechem United FC](https://bufc-website.vercel.app) official website, built with [Moleculer](https://moleculer.services/) microservices framework.

## Tech Stack

- **Runtime:** Node.js (LTS)
- **Framework:** Moleculer v0.14
- **Database:** MongoDB (Mongoose ODM)
- **Auth:** JWT + bcrypt
- **Email:** Nodemailer + Handlebars templates

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Copy and configure environment variables
cp .env.example .env
# Edit .env with your MongoDB URI, JWT secret, and SMTP credentials

# 3. Seed initial data (roles, admin user, email templates)
npm run seed:all

# 4. Start development server
npm run dev
```

The API will be available at `http://localhost:3001`.

## Project Structure

```
bufc-backend/
├── services/              # Moleculer services (business logic)
│   ├── api.service.js     # API Gateway (routes)
│   ├── auth.service.js    # Authentication       [TODO: Gubli]
│   ├── email.service.js   # Email sending        [TODO: Gubli]
│   ├── template.service.js# Template management  [TODO: Gubli]
│   ├── contact.service.js # Contact form         [TODO]
│   ├── community.service.js # CSR projects       [TODO: Edward]
│   ├── notification.service.js # Notifications   [TODO]
│   ├── fixture.service.js # GPL fixtures         [TODO: Emmanuel]
│   └── models/            # Database schemas
│       ├── user/
│       ├── community/
│       ├── contact/
│       ├── template/
│       └── notification/
├── mixins/                # Reusable service mixins
│   ├── db.mixin.js        # Database adapter
│   └── mongoose-adapter-fixed.js
├── middlewares/            # Request lifecycle hooks
│   ├── dbIdNormalizer.middleware.js
│   └── rbacPermissions.middleware.js
├── scripts/               # Seed and utility scripts
├── utils/                 # Shared utilities
├── tests/                 # Jest test suites
├── moleculer.config.js    # Broker configuration
├── package.json
└── .env
```

## Phase 1 Services

| Service | Status | Owner | Description |
|---------|--------|-------|-------------|
| Auth | 🔲 TODO | Gubli | Register, login, JWT, password reset |
| Email | 🔲 TODO | Gubli | SMTP email sending |
| Template | 🔲 TODO | Gubli | Handlebars email templates |
| Contact | 🔲 TODO | TBD | Contact form → email forwarding |
| Community | 🔲 TODO | Edward | CSR project posts (admin publishes) |
| Notification | 🔲 TODO | TBD | In-app + email notifications |
| Fixture | 🔲 TODO | Emmanuel | Ghana Premier League API integration |

## API Endpoints

### Auth (Public)
- `POST /api/auth/register` - Create account
- `POST /api/auth/login` - Login → JWT token
- `POST /api/auth/forgot-password` - Request password reset
- `POST /api/auth/reset-password` - Reset with token

### User (Authenticated)
- `GET /api/user/profile` - Get own profile
- `PATCH /api/user/profile` - Update profile
- `POST /api/user/change-password` - Change password

### Contact
- `POST /api/contact` - Submit contact form (public)
- `GET /api/contact` - List submissions (admin)
- `PATCH /api/contact/:id/read` - Mark as read (admin)

### Community (CSR)
- `GET /api/community` - List published projects (public)
- `GET /api/community/:id` - Get single project (public)
- `POST /api/community` - Create project (admin)
- `PATCH /api/community/:id` - Update project (admin)
- `POST /api/community/:id/publish` - Publish (admin)

### Fixtures
- `GET /api/fixtures/upcoming` - Upcoming BUFC matches
- `GET /api/fixtures/results` - Past results
- `GET /api/fixtures/table` - GPL league table

### Health
- `GET /api/health` - Service status

## Team

- **Emmanuel Kojo** — Senior Developer / PM / QA Lead
- **Gubli** — Fullstack Developer (Auth, Email, Template)
- **Edward** — Fullstack Dev, Backend-heavy (Community service)
- **Makafui** — UI/UX / Frontend Developer
- **King David** — UI/UX / Frontend Developer

## SOP

See `BUFC_BACKEND_SOP.pdf` for the full Standard Operating Procedure.
