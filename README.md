# Anoble Photo Sorter

A professional web application for sorting thousands of photos stored in Wasabi S3 (or S3-compatible) storage. Built with React (JavaScript/JSX) and Node.js/Express, featuring intuitive swipe controls, tagging system, and efficient thumbnail management.

## 🚀 Features

### Core Functionality
- **Folder Navigation**: Browse S3 bucket prefixes as folder structures
- **Photo Sorting**: Intuitive swipe gestures and button controls
- **Tagging System**: Create and assign multiple tags to photos
- **Status Management**: Track photos as complete, incomplete, to review, or deleted with partial/full selection states
- **Undo System**: Revert last actions with full state restoration
- **Soft Delete**: Move deleted photos to designated folder while preserving originals
- **Centralized Manifests**: Wasabi-hosted JSON manifests per match keep status, tags, and history synchronized

### User Interface
- **Mobile-First Design**: Optimized for touch devices with responsive layout
- **Swipe Controls**: Left (review), Up (incomplete), Right (complete), Down (delete)
- **Arrow Controls**: Desktop-friendly arrow buttons that mirror swipe actions
- **Preview Panel**: Thumbnail grid for quick navigation
- **Real-time Progress**: Visual progress tracking with file counts

### Performance Features
- **Aggressive Preloading**: Buffer system loads images ahead for smooth navigation
- **Thumbnail Support**: Pre-generated thumbnails for fast browsing
- **Signed URLs**: Secure, temporary access to S3 objects
- **Optimized Navigation**: Handles thousands of photos efficiently

## 🛠️ Tech Stack

- **Frontend**: React 18 (JavaScript/JSX), separated CSS modules
- **Backend**: Node.js/Express with AWS SDK v3
- **Storage**: Wasabi S3 (photos + manifests)
- **Build Tool**: Vite
- **Development**: Concurrent development servers

## 📦 Installation

### Prerequisites
- Node.js 18+ and npm
- Wasabi S3 account with bucket access
- S3 bucket with proper CORS configuration

### Setup Steps

1. **Clone and Install**
   ```bash
   git clone <repository-url>
   cd anoble-sorter
   npm install
   ```

2. **Environment Configuration**
   Create a `.env` file in the root directory:
   ```env
   WASABI_ACCESS_KEY_ID=your_access_key_here
   WASABI_SECRET_ACCESS_KEY=your_secret_key_here
   WASABI_REGION=ca-central-1
   WASABI_ENDPOINT=https://s3.ca-central-1.wasabisys.com
   WASABI_BUCKET_NAME=anoble-packs
   WASABI_MANIFEST_BUCKET=anoble-packs
   WASABI_MANIFEST_PREFIX=manifests
   WASABI_THUMB_PREFIX=_thumbs
   PORT=3001
   ```

3. **CORS Configuration**
   Configure your Wasabi bucket CORS policy:
   ```json
   [
     {
       "AllowedOrigins": ["http://localhost:3000", "https://yourdomain.com"],
       "AllowedMethods": ["GET", "PUT", "POST", "DELETE", "HEAD"],
       "AllowedHeaders": ["*"],
       "MaxAgeSeconds": 3000
     }
   ]
   ```

## 🚀 Usage

### Development
```bash
npm run dev
```
Starts both frontend (port 3000) and backend (port 3001) servers concurrently.

### Production Build
```bash
npm run build
npm start
```

### Scripts
- `npm run dev` - Start development servers
- `npm run dev:client` - Frontend only
- `npm run dev:server` - Backend only
- `npm run build` - Build for production
- `npm start` - Start production server

### Thumbnail generation

Uploads generate a 640px JPEG thumbnail (stored under `${matchId}/${WASABI_THUMB_PREFIX}/`). The frontend automatically prefers that thumbnail in the library view and falls back to the original when unavailable. Existing folders can opt-in by backfilling thumbnails with a background job using the same prefix.

## 📁 Project Structure

```
anoble-sorter/
├── server/                 # Backend Express server
│   ├── config/
│   │   └── s3.js          # AWS S3 client configuration
│   ├── routes/
│   │   ├── api.js         # API endpoints for actions
│   │   └── s3.js          # S3 operations endpoints
│   └── index.js           # Server entry point
├── src/                   # Frontend React application
│   ├── components/
│   │   ├── PrefixBrowser/ # Folder navigation
│   │   ├── PhotoSorter/   # Main sorting interface
│   │   ├── TopBar/        # Header with tags and controls
│   │   ├── ImageViewer/   # Photo display with zoom
│   │   ├── ControlPanel/  # Action buttons
│   │   ├── PreviewPanel/  # Thumbnail grid
│   │   ├── SwipeHandler/  # Touch gesture handling
│   │   └── LoadingSpinner/
│   ├── App.jsx            # Main application
│   └── index.css          # Global styles
├── .env                   # Environment variables
└── README.md
```

## 🎮 Controls

### Swipe Gestures (Mobile)
- **→ Right**: Tag as complete (requires selected tags)
- **↑ Up**: Tag as incomplete/partial (requires selected tags)  
- **← Left**: Mark for review
- **↓ Down**: Delete (move to deleted folder)

### Keyboard Shortcuts (Desktop)
- **Arrow Keys**: Same actions as swipe gestures
- **Double-click**: Zoom image

### Mouse Controls
- **Arrow Buttons**: Located in top-right corner
- **Action Buttons**: Bottom control panel
- **Navigation**: Left/right arrows or thumbnail panel

## 🔧 API Endpoints

### S3 Operations
- `GET /api/prefixes` - List folder prefixes
- `GET /api/files` - List files in prefix
- `POST /api/signed-url` - Get signed URL for file
- `POST /api/signed-urls` - Get multiple signed URLs
- `POST /api/copy` - Copy S3 object

### Match & Photo Management
- `GET /api/matches` - List available matches in the manifest bucket
- `GET /api/match/:id/manifest` - Fetch the manifest for a match
- `POST /api/match/:id/manifest` - Save manifest changes
- `GET /api/match/:id/photos` - List raw photo filenames for the match
- `POST /api/match/:id/photos` - Upload a new photo (multipart form-data)
- `GET /api/match/:id/photos/:filename` - Obtain a signed URL for a photo

## 📸 Thumbnail System

### Recommended Structure
```
folder-manifests/
├── match-test/
│   ├── manifest.json
│   ├── photo1.jpg
│   └── photo2.jpg
├── match-ndg-vs-hsc/
│   ├── manifest.json
│   ├── photo1.jpg
│   └── photo2.jpg
└── ...
```

Each match folder stores the canonical `manifest.json` alongside the source photos in Wasabi.

### Thumbnail Generation
- Create thumbnails at 300x300px (or desired size)
- Store in `.thumbs/` folder with same filename
- App will fallback to signed URLs if thumbnails missing

## 🔒 Security

### Environment Variables
- Never expose AWS credentials to frontend
- All S3 operations handled server-side
- Signed URLs provide temporary, secure access

### CORS Configuration
- Restrict origins to your domains
- Configure appropriate methods and headers
- Set reasonable MaxAgeSeconds

## 🚀 Deployment

### Production Considerations
1. **Environment Variables**: Set production values
2. **CORS**: Update allowed origins for your domain
3. **SSL**: Use HTTPS in production
4. **Process Management**: Use PM2 or similar for server management
5. **Build Optimization**: Run `npm run build` before deployment

### Docker (Optional)
```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build
EXPOSE 3001
CMD ["npm", "start"]
```

## 🐛 Troubleshooting

### Common Issues

**CORS Errors**
- Verify bucket CORS configuration
- Check allowed origins match your domain
- Ensure all required methods are allowed

**Images Not Loading**
- Verify AWS credentials are correct
- Check bucket permissions
- Ensure signed URL generation is working

**Slow Performance**
- Implement thumbnail pre-generation
- Increase preload buffer size
- Optimize image sizes

**Touch Controls Not Working**
- Verify `touch-action: none` is applied
- Check for conflicting event handlers
- Test on actual mobile devices

## 📄 License

This project is licensed under the MIT License.

## 🤝 Contributing

1. Fork the repository
2. Create feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit changes (`git commit -m 'Add AmazingFeature'`)
4. Push to branch (`git push origin feature/AmazingFeature`)
5. Open Pull Request

## 📞 Support

For issues and questions:
1. Check existing GitHub issues
2. Create new issue with detailed description
3. Include environment details and error messages
## 📄 Folder Manifest Structure

Each match folder stores a `manifest.json` in the Wasabi bucket `folder-manifests`. The manifest keeps tags, statuses, history, and progress for every image.

```json
{
  "match": "example-event",
  "version": 2,
  "photos": [
    {
      "filename": "img001.jpg",
      "key": "example-event/img001.jpg",
      "tags": ["team-a", "player-9"],
      "status": "incomplete",
      "selected": true,
      "selectionState": "partial",
      "display": true
    }
  ],
  "tags": [
    { "name": "team-a", "usageCount": 12 }
  ],
  "statusDefinitions": [
    { "id": "incomplete", "label": "Incomplet" },
    { "id": "complete", "label": "Complet" },
    { "id": "to_review", "label": "À revoir" },
    { "id": "deleted", "label": "Supprimé" }
  ],
  "selectionStates": [
    { "id": "none", "label": "Non sélectionnée" },
    { "id": "partial", "label": "Partielle" },
    { "id": "complete", "label": "Complète" }
  ]
}
```

Statuses and selection states are extensible; new values can be introduced without breaking existing records.
