# YouTube

En el campo de YouTube se pega el link completo del directo o solo su id de 11 caracteres. Solo se leen los mensajes destacados (no el chat común).

- **Método favorito: API oficial de YouTube.** Necesita una clave de la API de YouTube Data v3, que se lee **solo de la variable de entorno `YT_API_KEY`** (en `.env` en local, y en las variables de entorno de Vercel en línea). Nunca se escribe en el código ni llega al navegador. En Google Cloud conviene restringirla a «YouTube Data API v3». La API tiene una cuota diaria.
- **Respaldo: InnerTube**, la interfaz interna de YouTube. No requiere clave, pero **no es una API oficial ni está documentada**: puede cambiar o limitar solicitudes sin aviso, y ve menos historial. Se usa si no hay clave o si la API falla (clave inválida, cuota agotada), con un aviso en pantalla. Nunca se usan los dos a la vez.
- YouTube indica cada cuánto se puede consultar (unos 30 s en un chat movido); el lector respeta ese ritmo.
- **Límites conocidos:** si la pestaña estuvo dormida mucho tiempo, o si el chat es muy movido, pueden faltar pagos de bajo monto (la pantalla lo avisa cuando pasa lo primero). Los colores de algunos niveles son provisionales y el formato de las membresías no está del todo verificado.
