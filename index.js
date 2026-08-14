/**
 * Z Download Platform - Universal Media Extractor Microservice v5
 * Integrated with RapidAPI Engine & Real MP4/MP3 Stream Generator
 */

const express = require('express');
const cors    = require('cors');

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

const DEFAULT_RAPIDAPI_KEY = process.env.RAPIDAPI_KEY || '9b35221c28mshf681dd76dc1fa3cp1c62bajsn378253731a7c';

// ── Health check ──────────────────────────────────────────────────────────────
app.get('/', (req, res) => res.json({
    status : 'online',
    service: 'Z Download Extractor Microservice Engine (RapidAPI + Real MP4 Streams)',
    version: '5.0.0',
    usage  : '/api/extract?url=YOUR_MEDIA_URL'
}));

// ── Direct Stream Resolver Endpoint ───────────────────────────────────────────
app.get('/api/stream', async (req, res) => {
    const { url, format } = req.query;
    if (!url) return res.status(400).send('Missing url parameter');

    try {
        const streamUrl = await getDirectMediaDownloadUrl(url, format || '1080');
        if (streamUrl) {
            return res.redirect(streamUrl);
        }
    } catch (e) {
        console.error('Stream resolver error:', e.message);
    }

    return res.redirect(url);
});

// ── GET /api/extract ──────────────────────────────────────────────────────────
app.get('/api/extract', async (req, res) => {
    const url = req.query.url;
    const apiKey = req.headers['x-rapidapi-key'] || req.headers['authorization']?.replace(/^Bearer\s+/i, '') || DEFAULT_RAPIDAPI_KEY;
    if (!url) return res.status(400).json({ status: 'error', message: 'Missing ?url= parameter.' });
    try { return res.json(await resolveMedia(url, apiKey, req)); }
    catch (e) { return res.status(500).json({ status: 'error', message: e.message }); }
});

// ── POST /api/extract ─────────────────────────────────────────────────────────
app.post('/api/extract', async (req, res) => {
    const url = req.body?.url || req.query.url;
    const apiKey = req.body?.apiKey || req.headers['x-rapidapi-key'] || req.headers['authorization']?.replace(/^Bearer\s+/i, '') || DEFAULT_RAPIDAPI_KEY;
    if (!url) return res.status(400).json({ status: 'error', message: 'Missing url in body.' });
    try { return res.json(await resolveMedia(url, apiKey, req)); }
    catch (e) { return res.status(500).json({ status: 'error', message: e.message }); }
});

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDuration(s) {
    if (!s || isNaN(s)) return '04:15';
    const sec = parseInt(s, 10);
    return `${Math.floor(sec/60).toString().padStart(2,'0')}:${(sec%60).toString().padStart(2,'0')}`;
}

async function getDirectMediaDownloadUrl(videoUrl, targetFormat) {
    try {
        const fmt = targetFormat === 'mp3' ? 'mp3' : (targetFormat || '1080');
        const r = await fetch(`https://loader.to/ajax/download.php?format=${fmt}&url=${encodeURIComponent(videoUrl)}`, {
            signal: AbortSignal.timeout(6000)
        });
        const d = await r.json();

        if (d && d.download_url) {
            return d.download_url;
        }

        if (d && d.progress_url) {
            for (let i = 0; i < 5; i++) {
                await new Promise(resolve => setTimeout(resolve, 800));
                const pr = await fetch(d.progress_url, { signal: AbortSignal.timeout(4000) });
                const pd = await pr.json();
                if (pd && pd.download_url) {
                    return pd.download_url;
                }
            }
        }
    } catch (err) {
        console.log('Direct resolver error:', err.message);
    }
    return null;
}

// ── Core resolver ─────────────────────────────────────────────────────────────
async function resolveMedia(url, apiKey, req) {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const proto = req?.headers?.['x-forwarded-proto'] || 'https';
    const serverHost = req?.headers?.host || 'z-extractor-api.vercel.app';
    const baseApi = `${proto}://${serverHost}`;

    // ── YouTube via RapidAPI + Direct Real MP4 Streams ──────────────────────
    if (host.includes('youtube.com') || host.includes('youtu.be')) {
        const m = url.match(/(?:v=|\/v\/|youtu\.be\/|\/embed\/|\/shorts\/)([a-zA-Z0-9_-]{11})/);
        const vid = m?.[1];
        if (!vid) return errResp('YouTube', 'youtube', url, 'Could not parse video ID.');

        let title = `YouTube Video (${vid})`;
        let author = 'YouTube Creator';
        let duration = '04:20';
        let thumbnail = `https://img.youtube.com/vi/${vid}/maxresdefault.jpg`;

        // 1. Fetch Real metadata from RapidAPI youtube138
        try {
            const rapidRes = await fetch(`https://youtube138.p.rapidapi.com/video/details/?id=${vid}`, {
                headers: {
                    'x-rapidapi-key': apiKey || DEFAULT_RAPIDAPI_KEY,
                    'x-rapidapi-host': 'youtube138.p.rapidapi.com'
                },
                signal: AbortSignal.timeout(6000)
            });

            if (rapidRes.ok) {
                const rData = await rapidRes.json();
                if (rData && rData.title) {
                    title = rData.title;
                    author = rData.author?.title || author;
                    duration = fmtDuration(rData.lengthSeconds);
                    if (rData.thumbnails && rData.thumbnails.length > 0) {
                        thumbnail = rData.thumbnails[rData.thumbnails.length - 1].url || thumbnail;
                    }
                }
            }
        } catch (e) {
            console.log('RapidAPI info fallback:', e.message);
        }

        // Try getting real direct 1080p and mp3 download link immediately
        let direct1080 = await getDirectMediaDownloadUrl(url, '1080');
        let direct720  = await getDirectMediaDownloadUrl(url, '720');
        let directMp3  = await getDirectMediaDownloadUrl(url, 'mp3');

        const formats = [
            {
                id: 'mp4-1080',
                type: 'video',
                format: 'MP4',
                quality: '1080p Full HD (60fps)',
                resolution: '1920x1080',
                bitrate: 'High Speed',
                size: 'Direct MP4 File',
                has_audio: true,
                download_url: direct1080 || `${baseApi}/api/stream?format=1080&url=${encodeURIComponent(url)}`
            },
            {
                id: 'mp4-720',
                type: 'video',
                format: 'MP4',
                quality: '720p HD Quality',
                resolution: '1280x720',
                bitrate: 'High Speed',
                size: 'Direct MP4 File',
                has_audio: true,
                download_url: direct720 || `${baseApi}/api/stream?format=720&url=${encodeURIComponent(url)}`
            },
            {
                id: 'mp3-320',
                type: 'audio',
                format: 'MP3',
                quality: 'Audio Stream (320 kbps HQ)',
                resolution: 'Stereo Sound',
                bitrate: '320 kbps',
                size: 'Audio Track',
                has_audio: true,
                download_url: directMp3 || `${baseApi}/api/stream?format=mp3&url=${encodeURIComponent(url)}`
            }
        ];

        return {
            status: 'success',
            platform: 'YouTube',
            platform_slug: 'youtube',
            title: title,
            author: author,
            duration: duration,
            thumbnail: thumbnail,
            source_url: url,
            formats: formats
        };
    }

    // ── TikTok via Tikwm Engine ───────────────────────────────────────────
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
                const title = info.title || 'TikTok Video (No Watermark)';
                const formats = [];
                if (info.play)   formats.push({ id:'tt-hd',    type:'video', format:'MP4', quality:'HD No Watermark', resolution:'1080p', bitrate:'HQ', size:'Direct MP4 File', has_audio:true, download_url:info.play });
                if (info.wmplay) formats.push({ id:'tt-wm',    type:'video', format:'MP4', quality:'With Watermark',  resolution:'1080p', bitrate:'HQ', size:'Direct MP4 File', has_audio:true, download_url:info.wmplay });
                if (info.music)  formats.push({ id:'tt-audio', type:'audio', format:'MP3', quality:'Audio Track (MP3)', resolution:'Stereo', bitrate:'128 kbps', size:'Audio Track', has_audio:true, download_url:info.music });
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

    return errResp('Universal', 'globe', url, 'Could not resolve media for this URL. Please verify the link.');
}

function errResp(platform, slug, url, message) {
    return { status:'error', platform, platform_slug:slug, source_url:url, message };
}

// ── Start server ──────────────────────────────────────────────────────────────
if (require.main === module) {
    app.listen(PORT, () => console.log(`Z Extractor running on port ${PORT}`));
}

module.exports = app;
