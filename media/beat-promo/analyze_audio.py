"""Analyze real musical transients; extract a 40 s, unretimed promo soundtrack.
Requirements: numpy, scipy, imageio_ffmpeg (no additional packages).
"""
from pathlib import Path
import json, os, subprocess
import numpy as np
from scipy import signal
import imageio_ffmpeg

SOURCE = Path(os.environ.get('MUSIC_SOURCE', str(Path.home() / 'Desktop' / 'C019c - We Never（芷若初見）.mp3')))
OUT = Path(__file__).resolve().parent
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
SR, HOP, NFFT = 22050, 220, 1024
DURATION = 40.0

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    decoded = subprocess.run([FFMPEG, '-v', 'error', '-i', str(SOURCE), '-f', 'f32le', '-ac', '1', '-ar', str(SR), 'pipe:1'], capture_output=True, check=True).stdout
    y = np.frombuffer(decoded, dtype='<f4')
    song_duration = len(y) / SR
    freqs, times, z = signal.stft(y, SR, nperseg=NFFT, noverlap=NFFT-HOP, boundary=None)
    magnitude = np.abs(z)
    # Log-compressed spectral difference, half-wave rectified. Separate low-band
    # kick flux from broadband attacks to avoid treating sustained bass as beats.
    logged = np.log1p(magnitude * 100)
    positive = np.maximum(0, np.diff(logged, axis=1, prepend=logged[:, :1]))
    broad = positive[(freqs >= 80) & (freqs < 9500)].mean(axis=0)
    low = positive[(freqs >= 40) & (freqs < 240)].mean(axis=0)
    def scaled(v):
        return v / max(np.percentile(v, 95), 1e-8)
    envelope = .65 * scaled(broad) + .35 * scaled(low)
    envelope = np.maximum(0, envelope - signal.medfilt(envelope, 31) * .7)
    dt = HOP / SR
    # Analyze after the opening; estimate lag by FFT autocorrelation, 80-160 BPM.
    valid = (times >= 8) & (times < min(song_duration-3, 110))
    e = envelope[valid]
    ac = signal.fftconvolve(e-e.mean(), (e-e.mean())[::-1], mode='full')[len(e)-1:]
    lags = np.arange(int(60/160/dt), int(60/80/dt)+1)
    peaks, _ = signal.find_peaks(ac[lags])
    ranked = sorted(lags[peaks], key=lambda lag: ac[lag], reverse=True)[:6]
    if not ranked: ranked = [lags[np.argmax(ac[lags])]]
    candidates=[]
    for lag in ranked:
        bpm=60/(lag*dt)
        candidates.append({'bpm':round(float(bpm),3), 'autocorrelation':round(float(ac[lag]/ac[0]),4)})
    initial=60/(ranked[0]*dt)
    # Joint tempo/phase grid fit: interpolated onset energy at every expected beat.
    # Six minutes of temporal drift is avoided by fitting a defined 80 s region.
    fit_start, fit_end = 10, min(song_duration-3, 90)
    best=(-1,None,None)
    for bpm in np.arange(initial-2, initial+2.001, .025):
        period=60/bpm
        for phase in np.arange(0,period,dt):
            grid=np.arange(phase,fit_end,period)
            grid=grid[grid>=fit_start]
            score=np.mean(np.interp(grid,times,envelope))
            if score>best[0]: best=(float(score),float(bpm),float(phase))
    alignment,bpm,phase=best
    period=60/bpm
    # Keep starts beat aligned and after the opening. Prefer consistent low-end
    # transient energy over isolated loud hits; slight preference for earlier music.
    starts=np.arange(phase,song_duration-DURATION-.05,period)
    starts=starts[starts>=8]
    windows=[]
    for start in starts:
        mask=(times>=start)&(times<start+DURATION)
        frames=envelope[mask]
        grid=np.arange(start,start+DURATION,period)
        pulse=float(np.mean(np.interp(grid,times,envelope)))
        low_strength=float(np.mean(scaled(low)[mask]))
        # Earliest strong 40 s window wins over later structurally similar loops.
        score=pulse + .20*low_strength - .0015*float(start)
        windows.append((score,float(start),pulse,low_strength))
    score,start,pulse,low_strength=max(windows)
    segment=(times>=start)&(times<start+DURATION)
    peak_indices,_=signal.find_peaks(envelope,distance=int(.10/dt),prominence=.14)
    peak_indices=peak_indices[(times[peak_indices]>=start)&(times[peak_indices]<start+DURATION)]
    normal=max(float(np.percentile(envelope[segment],98)),1e-8)
    onsets=[{'time':round(float(times[i]-start),4),'strength':round(min(float(envelope[i]/normal),1.5),4)} for i in peak_indices]
    # Globally consistent musical grid, not onset-by-onset snapping (which jitters).
    beats=[round(float(t),4) for t in np.arange(0,DURATION,period)]
    # Recommend major edits on nominal 8-beat phrases; these are not measured bars.
    transitions=[]
    for idx in range(0,len(beats),8):
        t=beats[idx]
        near=[o for o in onsets if abs(o['time']-t)<.13]
        strongest=max(near,key=lambda o:o['strength']) if near else None
        transitions.append({'time':t,'beatIndex':idx,'accentOnset':strongest,'type':'opening' if idx==0 else 'phrase-cut','note':'8-beat grid suggestion; musical downbeat not manually verified'})
    data={
      'source':str(SOURCE),'sourceDuration':round(song_duration,3),'sourceStart':round(start,6),
      'duration':DURATION,'bpm':round(bpm,4),'beatPeriod':round(period,6),'beats':beats,'onsets':onsets,
      'mainTransitions':transitions,'sampleRate':48000,'channels':2,'playbackRate':1,
      'fadeIn':.12,'fadeOut':.65,'gainDb':-1.5,
      'analysis':{'method':'22050 Hz mono STFT log spectral flux; broadband+kick envelope; autocorrelation tempo; joint tempo/phase onset-grid fit; beat-aligned 40 s window selection',
       'hopSamples':HOP,'fftSize':NFFT,'fitStart':fit_start,'fitEnd':fit_end,'tempoCandidates':candidates,
       'gridOnsetScore':round(alignment,4),'selectedWindowPulseScore':round(pulse,4),
       'selectionReason':'Beat-aligned segment after 8 s intro with high recurring transient energy and clear low-frequency attacks; earlier windows preferred when scores are close. Original playback speed retained.',
       'limitations':'Automatic beat grid, not human-audited downbeats. Half/double-time ambiguity is inherent; 8-beat cuts are editorial suggestions.'}}
    (OUT/'audio-analysis.json').write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    (OUT/'beat-data.js').write_text('window.BEAT_DATA = '+json.dumps(data,ensure_ascii=False,separators=(',',':'))+';\n',encoding='utf-8')
    subprocess.run([FFMPEG,'-v','error','-y','-ss',str(start),'-i',str(SOURCE),'-t','40','-af','volume=-1.5dB,afade=t=in:st=0:d=0.12,afade=t=out:st=39.35:d=0.65','-ar','48000','-ac','2','-c:a','pcm_s16le',str(OUT/'audio.wav')],check=True)
    print(json.dumps({'sourceDuration':song_duration,'sourceStart':start,'bpm':bpm,'beatCount':len(beats),'onsetCount':len(onsets),'transitions':[x['time'] for x in transitions],'tempoCandidates':candidates},ensure_ascii=False,indent=2))

if __name__=='__main__': main()
