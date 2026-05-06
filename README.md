# Salud-Conecta-AI
Salud-Conecta AI es una plataforma digital diseñada para reducir la brecha entre los ciudadanos y los servicios de salud preventiva. No se trata solo de un chatbot, sino de un ecosistema tecnológico que utiliza Inteligencia Artificial para ofrecer un triaje preliminar (pre-clasificación de síntomas)

## Desarrollo Local

### Interfaz de Usuario (Frontend)
El proyecto ahora se encuentra dividido y requiere un servidor web para no bloquear llamadas a módulos (`<script src="...">` nativos o CORS policies).
Puedes iniciar un servidor de pruebas con Python:

```bash
python3 -m http.server 8000
```

Accede a `http://localhost:8000` para probar los cambios en tu computadora. La data local fue movida a `data.js`.

### Backend (Cloudflare Worker)
El intermediario proxy a la API de Groq reside en `worker.js`.
1. Asegúrate de tener instalado e inicializado el CLI de Wrangler (`npm i -g wrangler`).
2. Configura los secretos requeridos (la Groq API key, y `ALLOWED_ORIGIN`):
   ```bash
   wrangler secret put GROQ_API_KEY
   wrangler secret put ALLOWED_ORIGIN
   ```
3. Ejecuta el worker en modo local o realiza un deploy:
   ```bash
   wrangler deploy
   ```
