/**
 * Z Download Platform - Universal Media Extractor Microservice v3
 *
 * Returns DIRECT stream URLs (no proxy overhead) so any server can redirect to them.
 * Deployment: Vercel / Render / Railway (Free Tier Ready)
 */

const express = require('express');
const cors    = require('cors');

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

const PIPED_INSTANCES = [
    'https://api.piped.private.coffee',
    'https://pipedapi.kavin.rocks',
    'https://piped-api.garudalinux.org'
];

// ── Health check ──────────────────────────────────────────────────────────────
app.get('/', (req, res) => res.json({
    status : 'online',
    service: 'Z Download Extractor Microservice Engine',
    version: '3.0.0',
    usage  : '/api/extract?url=YOUR_MEDIA_URL'
}));

// ── GET /api/extract ──────────────────────────────────────────────────────────
app.get('/api/extract', async (req, res) => {
    const url = req.query.url;
    if (!url) return res.status(400).json({ status: 'error', message: 'Missing ?url= parameter.' });
    try { return res.json(await resolveMedia(url)); }
    catch (e) { return res.status(500).json({ status: 'error', message: e.message }); }
});

// ── POST /api/extract ─────────────────────────────────────────────────────────
app.post('/api/extract', async (req, res) => {
    const url = req.body?.url || req.query.url;
    if (!url) return res.status(400).json({ status: 'error', message: 'Missing url in body.' });
    try { return res.json(await resolveMedia(url)); }
    catch (e) { return res.status(500).json({ status: 'error', message: e.message }); }
});

// ── PROXY /api/proxy (streams remote file through this server) ────────────────
const https = require('https');
const http  = require('http');

app.get('/api/proxy', (req, res) => {
    const streamUrl = req.query.url;
    const filename  = req.query.filename || 'download.mp4';

    if (!streamUrl || !/^https?:\/\//i.test(streamUrl))
        return res.status(400).json({ status: 'error', message: 'Invalid stream URL.' });

    const proto = streamUrl.startsWith('https') ? https : http;
    proto.get(streamUrl, {
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
            'Accept': '*/*',
            'Range': req.headers['range'] || 'bytes=0-'
        }
    }, upstream => {
        // Follow redirects
        if ([301,302,307,308].includes(upstream.statusCode) && upstream.headers.location) {
            return res.redirect(`/api/proxy?url=${encodeURIComponent(upstream.headers.location)}&filename=${encodeURIComponent(filename)}`);
        }
        const ext = filename.split('.').pop().toLowerCase();
        const mime = ext === 'mp3' || ext === 'm4a' ? 'audio/mpeg' : ext === 'webm' ? 'video/webm' : 'video/mp4';
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Type', upstream.headers['content-type'] || mime);
        res.setHeader('Access-Control-Allow-Origin', '*');
        if (upstream.headers['content-length']) res.setHeader('Content-Length', upstream.headers['content-length']);
        if (upstream.headers['content-range'])  res.setHeader('Content-Range',  upstream.headers['content-range']);
        res.status(upstream.statusCode === 206 ? 206 : 200);
        upstream.pipe(res);
    }).on('error', err => {
        if (!res.headersSent) res.status(500).json({ status: 'error', message: err.message });
    });
});

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDuration(s) {
    if (!s || isNaN(s)) return '03:30';
    const sec = parseInt(s, 10);
    return `${Math.floor(sec/60).toString().padStart(2,'0')}:${(sec%60).toString().padStart(2,'0')}`;
}

function fmtSize(bytes) {
    if (!bytes) return 'Direct Stream';
    const mb = parseInt(bytes) / (1024 * 1024);
    return mb > 1 ? `${mb.toFixed(1)} MB` : `${(parseInt(bytes)/1024).toFixed(0)} KB`;
}

function safeName(str) {
    return (str || 'video').replace(/[^a-zA-Z0-9]/g, '_').slice(0, 50);
}

// ── Core resolver ─────────────────────────────────────────────────────────────
async function resolveMedia(url) {
    const { hostname: host } = new URL(url);

    // ── YouTube via Piped ──────────────────────────────────────────────────
    if (host.includes('youtube.com') || host.includes('youtu.be')) {
        const m = url.match(/(?:v=|\/v\/|youtu\.be\/|\/embed\/|\/shorts\/)([a-zA-Z0-9_-]{11})/);
        const vid = m?.[1];
        if (!vid) return errResp('YouTube', 'youtube', url, 'Could not parse video ID.');

        const thumb = `https://img.youtube.com/vi/${vid}/hqdefault.jpg`;

        for (const inst of PIPED_INSTANCES) {
            try {
                const r = await fetch(`${inst}/streams/${vid}`, { signal: AbortSignal.timeout(6000) });
                if (!r.ok) continue;
                const d = await r.json();
                if (!d?.videoStreams?.length && !d?.audioStreams?.length) continue;

                const title    = d.title    || `YouTube Video ${vid}`;
                const author   = d.uploader || 'YouTube Creator';
                const duration = fmtDuration(d.duration);
                const thumbnail = d.thumbnailUrl || thumb;
                const formats  = [];

                const seen = new Set();
                for (const vs of (d.videoStreams || [])) {
                    // Skip LBRY (requires auth) and HLS (playlist, not downloadable file)
                    if (!vs.url) continue;
                    if (vs.quality === 'LBRY' || vs.quality === 'LBRY HLS') continue;
                    if (vs.format === 'HLS' || vs.format === 'WEBM_VP9') continue;
                    if (seen.has(vs.quality)) continue;
                    seen.add(vs.quality);
                    formats.push({
                        id          : `mp4-${(vs.quality||'hd').replace(/\W/g,'')}`,
                        type        : 'video',
                        format      : 'MP4',
                        quality     : vs.quality || 'HD',
                        resolution  : vs.quality || '360p',
                        bitrate     : vs.fps ? `${vs.fps} fps` : 'Standard',
                        size        : fmtSize(vs.contentLength),
                        has_audio   : !vs.videoOnly,
                        download_url: vs.url
                    });
                }

                for (const as of (d.audioStreams || []).slice(0, 2)) {
                    if (!as.url) continue;
                    formats.push({
                        id          : `mp3-${as.bitrate||320}`,
                        type        : 'audio',
                        format      : 'MP3',
                        quality     : `Audio (${as.bitrate||320} kbps)`,
                        resolution  : 'Stereo',
                        bitrate     : `${as.bitrate||320} kbps`,
                        size        : fmtSize(as.contentLength),
                        has_audio   : true,
                        download_url: as.url      // ← DIRECT stream URL
                    });
                }

                if (formats.length) {
                    return { status:'success', platform:'YouTube', platform_slug:'youtube', title, author, duration, thumbnail, source_url:url, formats };
                }
            } catch { /* try next */ }
        }

        return errResp('YouTube', 'youtube', url, 'All extraction engines are currently busy. Please try again in a moment.');
    }

    // ── TikTok via Tikwm ──────────────────────────────────────────────────
    if (host.includes('tiktok.com')) {
        try {
            const r = await fetch('https://www.tikwm.com/api/', {
                method : 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body   : `url=${encodeURIComponent(url)}&count=12&cursor=0&web=1&hd=1`,
                signal : AbortSignal.timeout(6000)
            });
            const d = await r.json();
            if (d?.code === 0 && d?.data) {
                const info = d.data;
                const title = info.title || 'TikTok Video';
                const formats = [];
                if (info.play)   formats.push({ id:'tt-hd',    type:'video', format:'MP4', quality:'HD No Watermark', resolution:'1080p', bitrate:'HQ', size:'Direct Stream', has_audio:true, download_url:info.play });
                if (info.wmplay) formats.push({ id:'tt-wm',    type:'video', format:'MP4', quality:'With Watermark',  resolution:'1080p', bitrate:'HQ', size:'Direct Stream', has_audio:true, download_url:info.wmplay });
                if (info.music)  formats.push({ id:'tt-audio', type:'audio', format:'MP3', quality:'Audio Track',     resolution:'Stereo', bitrate:'128 kbps', size:'Audio', has_audio:true, download_url:info.music });
                if (formats.length) {
                    return {
                        status:'success', platform:'TikTok', platform_slug:'tiktok',
                        title, author:`@${info.author?.unique_id||'tiktok_creator'}`,
                        duration: fmtDuration(info.duration),
                        thumbnail: info.cover || 'https://images.unsplash.com/photo-1611162616305-c69b3fa7fbe0?w=600&auto=format&fit=crop&q=80',
                        source_url: url, formats
                    };
                }
            }
        } catch { /* fallthrough */ }
        return errResp('TikTok', 'tiktok', url, 'TikTok extraction failed. The link may be private or unavailable.');
    }

    // ── Instagram ─────────────────────────────────────────────────────────
    if (host.includes('instagram.com')) {
        return errResp('Instagram', 'instagram', url, 'Instagram videos require a login session and cannot be downloaded automatically. Try a YouTube or TikTok link.');
    }

    // ── Facebook ──────────────────────────────────────────────────────────
    if (host.includes('facebook.com') || host.includes('fb.watch')) {
        return errResp('Facebook', 'facebook', url, 'Facebook videos require authentication to download. Try a YouTube or TikTok link.');
    }

    // ── Twitter / X ───────────────────────────────────────────────────────
    if (host.includes('twitter.com') || host.includes('x.com')) {
        return errResp('Twitter / X', 'twitter', url, 'Twitter/X video extraction requires API access. Try a YouTube or TikTok link.');
    }

    return errResp('Unknown', 'globe', url, 'This platform is not yet supported. Currently supported: YouTube, TikTok.');
}

function errResp(platform, slug, url, message) {
    return { status:'error', platform, platform_slug:slug, source_url:url, message };
}

// ── Start server ──────────────────────────────────────────────────────────────
if (require.main === module) {
    app.listen(PORT, () => console.log(`Z Extractor running on port ${PORT}`));
}

module.exports = app;
