FROM python:3.11-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg \
 && rm -rf /var/lib/apt/lists/*

# Hugging Face lance les Spaces Docker avec l'utilisateur 1000.
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user PATH=/home/user/.local/bin:$PATH TORCH_HOME=/home/user/.cache/torch PYTHONUNBUFFERED=1
WORKDIR /home/user/app

RUN pip install --no-cache-dir --user torch==2.5.1 torchaudio==2.5.1 --index-url https://download.pytorch.org/whl/cpu
RUN pip install --no-cache-dir --user demucs==4.0.1 requests==2.32.3 "numpy<2"
# Le modèle est téléchargé une fois pour toutes pendant la construction.
RUN python -c "from demucs.pretrained import get_model; get_model('htdemucs_6s')"

COPY --chown=user app.py .
EXPOSE 7860
CMD ["python", "app.py"]
