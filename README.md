# NiceRec Web

A web app that extracts travel recommendations from YouTube videos. Paste a travel video URL and get a list of all mentioned restaurants, attractions, and hotels.

## Features

- Extract locations from YouTube travel videos
- Analyze video descriptions and text overlays using AI (Claude)
- Geocode locations with Google Maps
- Clean, responsive UI matching the iOS app design

## Prerequisites

Before deploying, you'll need:

1. **Claude API Key** - Get from [Anthropic Console](https://console.anthropic.com/)
2. **Google Maps API Key** - Get from [Google Cloud Console](https://console.cloud.google.com/)
   - Enable the **Geocoding API** for your project

## Local Development

1. Clone the repository and install dependencies:
   ```bash
   cd nicerec-web
   npm install
   ```

2. Create a `.env.local` file with your API keys:
   ```
   CLAUDE_API_KEY=your_claude_api_key_here
   GOOGLE_MAPS_API_KEY=your_google_maps_api_key_here
   ```

3. Run the development server:
   ```bash
   npm run dev
   ```

4. Open [http://localhost:3000](http://localhost:3000) in your browser

## Deployment to Vercel (Recommended)

Vercel is the easiest way to deploy Next.js apps. Here's how:

### Option 1: Deploy via GitHub

1. **Push your code to GitHub:**
   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   git remote add origin https://github.com/YOUR_USERNAME/nicerec-web.git
   git push -u origin main
   ```

2. **Connect to Vercel:**
   - Go to [vercel.com](https://vercel.com) and sign in with GitHub
   - Click "New Project"
   - Import your `nicerec-web` repository
   - Add environment variables:
     - `CLAUDE_API_KEY` = your Claude API key
     - `GOOGLE_MAPS_API_KEY` = your Google Maps API key
   - Click "Deploy"

3. Your app will be live at `https://nicerec-web.vercel.app` (or your custom domain)

### Option 2: Deploy via Vercel CLI

1. Install Vercel CLI:
   ```bash
   npm install -g vercel
   ```

2. Deploy:
   ```bash
   vercel
   ```

3. Add environment variables in Vercel dashboard or via CLI:
   ```bash
   vercel env add CLAUDE_API_KEY
   vercel env add GOOGLE_MAPS_API_KEY
   ```

4. Redeploy to apply environment variables:
   ```bash
   vercel --prod
   ```

## Other Deployment Options

### Netlify

1. Push code to GitHub
2. Connect repository on [netlify.com](https://netlify.com)
3. Set build command: `npm run build`
4. Set publish directory: `.next`
5. Add environment variables in Netlify dashboard

### Railway

1. Push code to GitHub
2. Create new project on [railway.app](https://railway.app)
3. Add environment variables
4. Deploy automatically from GitHub

### Self-Hosted (Docker)

Create a `Dockerfile`:
```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
EXPOSE 3000
CMD ["npm", "start"]
```

Build and run:
```bash
docker build -t nicerec-web .
docker run -p 3000:3000 \
  -e CLAUDE_API_KEY=your_key \
  -e GOOGLE_MAPS_API_KEY=your_key \
  nicerec-web
```

## Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `CLAUDE_API_KEY` | Anthropic Claude API key | Yes |
| `GOOGLE_MAPS_API_KEY` | Google Maps Geocoding API key | Yes |

## Tech Stack

- **Framework:** Next.js 16 with App Router
- **Language:** TypeScript
- **Styling:** Tailwind CSS
- **AI:** Claude API (Anthropic)
- **Maps:** Google Maps Geocoding API

## Project Structure

```
nicerec-web/
├── src/
│   ├── app/
│   │   ├── api/process/     # API route for video processing
│   │   ├── processing/      # Processing page with progress
│   │   ├── results/         # Results page with locations
│   │   ├── page.tsx         # Home page
│   │   └── layout.tsx       # Root layout
│   └── lib/
│       ├── types.ts         # TypeScript types
│       ├── youtube-service.ts
│       ├── claude-service.ts
│       └── google-maps-service.ts
├── .env.example
└── package.json
```

## API Costs

The app uses the following paid APIs:

- **Claude API:** ~$0.01-0.02 per video (for location extraction)
- **Google Maps Geocoding:** Free up to 2,500 requests/day, then $5/1000 requests
- **Backend APIs:** The app uses `nicerec-api.vercel.app` for video info extraction (free)
