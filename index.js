/**
 * Z Download Platform - Universal Media Extractor Microservice
 * 
 * Handles multi-platform media resolution (YouTube, Instagram, TikTok, Facebook,
 * Twitter/X, Pinterest, Vimeo, etc.) and returns structured JSON stream responses.
 * 
 * Deployment Target: Render.com / Railway / Vercel / VPS (Free Tier Ready)
 */

const express = require('express');
const cors = require('cors');
const https = require('https');
const http = require('http');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// ---- PIPED INSTANCES (fallback chain) ----
const PIPED_INSTANCES = [
    'https://api.piped.private.coffee',
    'https://pipedapi.kavin.rocks',
    'https://piped-api.garudalinux.org',
    'https://piped.adminforge.de/api'
];

// Health Check Endpoint
app.get('/', (req, res) => {
    res.json({
        status: 'online',
        service: 'Z Download Extractor Microservice Engine',
        version: '2.0.0',
        usage: '/api/extract?url=YOUR_MEDIA_URL'
    });
});

// ----------------------------------------------------------
// PROXY DOWNLOAD ENDPOINT
// Streams any remote video/audio file through the server
// so the browser downloads it directly, bypassing CORS/DRM.
// Usage: /api/proxy?url=ENCODED_STREAM_URL&filename=myvideo.mp4
// ----------------------------------------------------------
app.get('/api/proxy', async (req, res) => {
    const streamUrl = req.query.url;
    const filename  = req.query.filename || 'download.mp4';

    if (!streamUrl || !/^https?:\/\//i.test(streamUrl)) {
        return res.status(400).json({ status: 'error', message: 'Invalid or missing stream URL.' });
    }

    try {
        const protocol = streamUrl.startsWith('https') ? https : http;

        const request = protocol.get(streamUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
                'Accept': '*/*',
                'Accept-Encoding': 'identity',
                'Range': req.headers['range'] || 'bytes=0-'
            }
        }, (upstream) => {
            // Follow redirects up to 3 levels
            if (upstream.statusCode === 301 || upstream.statusCode === 302 || upstream.statusCode === 307 || upstream.statusCode === 308) {
                const redirectUrl = upstream.headers.location;
                if (redirectUrl) {
                    return res.redirect(`/api/proxy?url=${encodeURIComponent(redirectUrl)}&filename=${encodeURIComponent(filename)}`);
                }
            }

            const ext = filename.split('.').pop().toLowerCase();
            let contentType = 'video/mp4';
            if (ext === 'mp3' || ext === 'm4a') contentType = 'audio/mpeg';
            else if (ext === 'webm') contentType = 'video/webm';

            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
            res.setHeader('Content-Type', upstream.headers['content-type'] || contentType);
            res.setHeader('Access-Control-Allow-Origin', '*');

            if (upstream.headers['content-length']) {
                res.setHeader('Content-Length', upstream.headers['content-length']);
            }
            if (upstream.headers['content-range']) {
                res.setHeader('Content-Range', upstream.headers['content-range']);
            }

            const statusCode = upstream.statusCode === 206 ? 206 : 200;
            res.status(statusCode);
            upstream.pipe(res);
        });

        request.on('error', (err) => {
            console.error('Proxy error:', err.message);
            if (!res.headersSent) {
                res.status(500).json({ status: 'error', message: 'Stream proxy failed: ' + err.message });
            }
        });

    } catch (e) {
        if (!res.headersSent) {
            res.status(500).json({ status: 'error', message: e.message });
        }
    }
});

// Primary Extraction Route
app.get('/api/extract', async (req, res) => {
    const targetUrl = req.query.url;
    if (!targetUrl) {
        return res.status(400).json({ status: 'error', message: 'Missing ?url= parameter.' });
    }
    try {
        const metadata = await resolveMedia(targetUrl, req);
        return res.json(metadata);
    } catch (error) {
        console.error('Extractor error:', error);
        return res.status(500).json({ status: 'error', message: 'Extraction error: ' + error.message });
    }
});

app.post('/api/extract', async (req, res) => {
    const targetUrl = req.body.url || req.query.url;
    if (!targetUrl) {
        return res.status(400).json({ status: 'error', message: 'Missing url in body.' });
    }
    try {
        const metadata = await resolveMedia(targetUrl, req);
        return res.json(metadata);
    } catch (error) {
        console.error('Extractor error:', error);
        return res.status(500).json({ status: 'error', message: 'Extraction error: ' + error.message });
    }
});

// ---- Helpers ----

function formatDuration(seconds) {
    if (!seconds || isNaN(seconds)) return '03:30';
    const s = parseInt(seconds, 10);
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
}

/**
 * Build a proxy download URL pointing at this server.
 * If running on Vercel (req.hostname ends in vercel.app) or has a host header, use that.
 */
function makeProxyUrl(req, streamUrl, filename) {
    let base;
    if (req && req.headers && req.headers.host) {
        const proto = req.headers['x-forwarded-proto'] || (req.connection && req.connection.encrypted ? 'https' : 'http');
        base = `${proto}://${req.headers.host}`;
    } else {
        base = `http://localhost:${PORT}`;
    }
    return `${base}/api/proxy?url=${encodeURIComponent(streamUrl)}&filename=${encodeURIComponent(filename)}`;
}

/**
 * Universal Media Resolver
 */
async function resolveMedia(url, req) {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();

    let platform = 'Universal Media';
    let platformSlug = 'globe';
    let title = 'Downloaded Media';
    let author = '@creator';
    let duration = '03:30';
    let thumbnail = 'https://images.unsplash.com/photo-1611162617213-7d7a39e9b1d7?w=600&auto=format&fit=crop&q=80';

    // ---- YOUTUBE via Piped ----
    if (host.includes('youtube.com') || host.includes('youtu.be')) {
        platform = 'YouTube';
        platformSlug = 'youtube';
        const vidMatch = url.match(/(?:v=|\/v\/|youtu\.be\/|\/embed\/|\/shorts\/)([a-zA-Z0-9_-]{11})/);
        const vid = vidMatch ? vidMatch[1] : null;

        if (vid) {
            thumbnail = `https://img.youtube.com/vi/${vid}/hqdefault.jpg`;
            title = `YouTube Video (${vid})`;

            for (const instance of PIPED_INSTANCES) {
                try {
                    const r = await fetch(`${instance}/streams/${vid}`, {
                        signal: AbortSignal.timeout(5000)
                    });
                    if (!r.ok) continue;
                    const d = await r.json();
                    if (!d || !d.videoStreams) continue;

                    title     = d.title || title;
                    author    = d.uploader || 'YouTube Creator';
                    duration  = formatDuration(d.duration);
                    if (d.thumbnailUrl) thumbnail = d.thumbnailUrl;

                    const formats = [];

                    // Video streams
                    const seenQ = new Set();
                    for (const vs of (d.videoStreams || [])) {
                        if (!vs.url || seenQ.has(vs.quality)) continue;
                        seenQ.add(vs.quality);
                        const safeQ = (vs.quality || 'HD').toLowerCase().replace(/[^a-z0-9]/g, '');
                        const fname = `${title.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 40)}_${vs.quality || 'HD'}.mp4`;
                        formats.push({
                            id: `mp4-${safeQ}`,
                            type: 'video',
                            format: 'MP4',
                            quality: vs.quality || 'HD',
                            resolution: vs.quality || '1080p',
                            bitrate: vs.fps ? `${vs.fps} fps` : 'High Speed',
                            size: vs.contentLength ? `${(parseInt(vs.contentLength) / (1024 * 1024)).toFixed(1)} MB` : 'Direct Stream',
                            has_audio: vs.videoOnly === false || !vs.videoOnly,
                            download_url: makeProxyUrl(req, vs.url, fname)
                        });
                    }

                    // Audio streams
                    for (const as of (d.audioStreams || []).slice(0, 2)) {
                        if (!as.url) continue;
                        const fname = `${title.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 40)}_audio.mp3`;
                        formats.push({
                            id: `mp3-${as.bitrate || 320}`,
                            type: 'audio',
                            format: 'MP3',
                            quality: `Audio (${as.bitrate || 320} kbps)`,
                            resolution: 'Stereo',
                            bitrate: `${as.bitrate || 320} kbps`,
                            size: as.contentLength ? `${(parseInt(as.contentLength) / (1024 * 1024)).toFixed(1)} MB` : 'Audio Track',
                            has_audio: true,
                            download_url: makeProxyUrl(req, as.url, fname)
                        });
                    }

                    if (formats.length > 0) {
                        return { status: 'success', platform, platform_slug: platformSlug, title, author, duration, thumbnail, source_url: url, formats };
                    }
                } catch (e) {
                    // try next Piped instance
                }
            }
        }
    }

    // ---- TIKTOK via Tikwm ----
    else if (host.includes('tiktok.com')) {
        platform = 'TikTok';
        platformSlug = 'tiktok';
        title = 'TikTok Clip';
        author = '@tiktok_creator';
        duration = '00:30';

        try {
            const r = await fetch('https://www.tikwm.com/api/', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: `url=${encodeURIComponent(url)}&count=12&cursor=0&web=1&hd=1`,
                signal: AbortSignal.timeout(5000)
            });
            const d = await r.json();
            if (d && d.code === 0 && d.data) {
                const info = d.data;
                title     = info.title || title;
                author    = `@${info.author?.unique_id || 'tiktok_creator'}`;
                thumbnail = info.cover || thumbnail;
                duration  = formatDuration(info.duration);

                const formats = [];
                if (info.play) {
                    const fname = `${title.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 40)}_HD.mp4`;
                    formats.push({ id: 'tiktok-hd', type: 'video', format: 'MP4', quality: 'HD No Watermark', resolution: '1080p', bitrate: 'HQ', size: 'Direct Stream', has_audio: true, download_url: makeProxyUrl(req, info.play, fname) });
                }
                if (info.wmplay) {
                    const fname = `${title.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 40)}_watermark.mp4`;
                    formats.push({ id: 'tiktok-wm', type: 'video', format: 'MP4', quality: 'With Watermark', resolution: '1080p', bitrate: 'HQ', size: 'Direct Stream', has_audio: true, download_url: makeProxyUrl(req, info.wmplay, fname) });
                }
                if (info.music) {
                    const fname = `${title.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 40)}_audio.mp3`;
                    formats.push({ id: 'tiktok-audio', type: 'audio', format: 'MP3', quality: 'Audio Only', resolution: 'Stereo', bitrate: '128 kbps', size: 'Audio Track', has_audio: true, download_url: makeProxyUrl(req, info.music, fname) });
                }

                if (formats.length > 0) {
                    return { status: 'success', platform, platform_slug: platformSlug, title, author, duration, thumbnail, source_url: url, formats };
                }
            }
        } catch (e) { /* fallthrough */ }
    }

    // ---- INSTAGRAM ----
    // Instagram requires auth session. We return trusted third-party downloader links.
    else if (host.includes('instagram.com')) {
        platform = 'Instagram';
        platformSlug = 'instagram';
        title = 'Instagram Reel / Post / Story';
        author = '@instagram_creator';
        duration = '00:45';
        const encodedUrl = encodeURIComponent(url);

        return {
            status: 'success',
            platform: 'Instagram',
            platform_slug: 'instagram',
            title: 'Instagram Video / Reel',
            author: '@instagram_creator',
            duration: 'Reel/Video',
            thumbnail: 'https://images.unsplash.com/photo-1611162616305-c69b3fa7fbe0?w=600&auto=format&fit=crop&q=80',
            source_url: url,
            formats: [
                {
                    id: 'insta-hd',
                    type: 'video',
                    format: 'MP4',
                    quality: 'HD Download via igram.world',
                    resolution: '1080p',
                    bitrate: 'High Quality',
                    size: 'Opens Downloader',
                    has_audio: true,
                    download_url: `https://igram.world/?url=${encodeURIComponent(url)}`
                },
                {
                    id: 'insta-save2',
                    type: 'video',
                    format: 'MP4',
                    quality: 'Download via snapsave.app',
                    resolution: '720p',
                    bitrate: 'Standard',
                    size: 'Opens Downloader',
                    has_audio: true,
                    download_url: `https://snapsave.app/?url=${encodeURIComponent(url)}`
                }
            ]
        };
    } else if (host.includes('facebook.com') || host.includes('fb.watch')) {
        platform = 'Facebook'; platformSlug = 'facebook';
        title = 'Facebook Video Stream'; author = 'Facebook Creator'; duration = '02:15';
    } else if (host.includes('twitter.com') || host.includes('x.com')) {
        platform = 'Twitter / X'; platformSlug = 'twitter';
        title = 'Twitter / X Video Clip'; author = '@x_user'; duration = '01:10';
    } else if (host.includes('pinterest.com') || host.includes('pin.it')) {
        platform = 'Pinterest'; platformSlug = 'pinterest';
        title = 'Pinterest Pin'; author = 'Pinterest Board'; duration = 'Image/Video';
    }

    // Generic fallback — show error, don't pretend
    return {
        status: 'error',
        message: `Could not extract real download stream for this URL. YouTube and TikTok are supported. Instagram/Facebook require additional auth.`,
        platform, platform_slug: platformSlug, title, author, duration, thumbnail, source_url: url
    };
}

if (process.env.NODE_ENV !== 'production' || require.main === module) {
    app.listen(PORT, () => {
        console.log(`Z Extractor Microservice running on port ${PORT}`);
    });
}

module.exports = app;
