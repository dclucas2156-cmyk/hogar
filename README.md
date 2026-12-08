# HOGAR+ EN ORDEN

Aplicación web para organizar los quehaceres de Caleb, Pierre y Diego.

## Probar ahora sin base de datos

1. Instala Node.js 20 o superior.
2. Copia `.env.example` como `.env` en la raíz del proyecto.
3. En `.env`, deja `DEMO_MODE=true`, cambia `ADMIN_PASSWORD` y genera un `JWT_SECRET`.
4. Abre una terminal en la raíz del proyecto y ejecuta:

   ```bash
   npm install
   npm start
   ```

5. Abre http://localhost:3000.

En modo demo, Express sirve tanto el frontend como el backend. No uses Live Server adicionalmente. El calendario, el inicio de sesión, las operaciones de administración y los avisos en tiempo real funcionan con datos guardados en memoria. **Los cambios se borran al reiniciar el servidor.** No requiere MySQL ni PostgreSQL.

## Credenciales

El usuario se configura con `ADMIN_USERNAME` y la contraseña con `ADMIN_PASSWORD` en `.env`.

## Cuando se cree la base de datos

Este proyecto utiliza **PostgreSQL**, no MySQL. Cuando tengas PostgreSQL:

1. Crea la base de datos `hogar_plus`.
2. En `.env`, cambia `DEMO_MODE=false`.
3. Configura `DATABASE_URL=postgresql://usuario:clave@localhost:5432/hogar_plus`.
4. Reinicia con `npm start`. El backend crea automáticamente las tablas necesarias.

Para Railway, agrega PostgreSQL al proyecto, configura `DEMO_MODE=false`, `DATABASE_URL` con la referencia de Railway, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `JWT_SECRET`, `NODE_ENV=production` y `TZ=America/Lima`.

## Seguridad

No subas `.env` al repositorio. Cambia la contraseña antes de publicar. No uses el modo demo como persistencia de producción.
