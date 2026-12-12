"""Isolated HTDemucs worker. Only ever reads and writes the job directory."""
from pathlib import Path
import sys

import soundfile as sf
import torch
from demucs.apply import apply_model
from demucs.pretrained import get_model

source = Path(sys.argv[1])
model = get_model("htdemucs_6s").eval()
data, rate = sf.read(source, dtype="float32", always_2d=True)
mix = torch.from_numpy(data.T).contiguous()
if mix.size(0) == 1:
    mix = mix.repeat(2, 1)
if mix.size(0) != 2:
    raise ValueError("Use mono or stereo audio.")
if rate != model.samplerate:
    from torchaudio.functional import resample
    mix = resample(mix, rate, model.samplerate)

ref = mix.mean(0)
center, scale = ref.mean(), ref.std().clamp_min(1e-6)
device = "cuda" if torch.cuda.is_available() else "cpu"
with torch.inference_mode():
    estimates = apply_model(model, ((mix - center) / scale)[None],
                            shifts=0, split=True, overlap=0.25, device=device)[0]
    estimates = estimates * scale + center / len(model.sources)
# Apply one gain to all stems to keep their relative volume intact.
estimates = estimates / estimates.abs().amax().clamp_min(1.0)
for name, wave in zip(model.sources, estimates):
    name = {"piano": "keys", "other": "song"}.get(name, name)
    sf.write(source.parent / (name + ".wav"), wave.cpu().T.numpy(),
             model.samplerate, subtype="PCM_16")


