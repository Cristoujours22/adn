# ADN - Sistema de Despieces de Melamina 

ADN es una aplicación desarrollada para ayudar a diseñadores y asesores de venta a crear, gestionar y optimizar **despieces de melamina**. Pensado para minimizar errores en producción, facilitar el manejo de servicios especiales y ofrecer herramientas para una gestión eficiente de archivos XML.

---

## Características principales

- Login de usuario con recuperación de contraseña vía correo electrónico.
- Gestión de roles: `Administrador`, `Diseñador` y `Vendedor`.
- Importación y exportación de archivos XML para los despieces.
- Identificación y conteo de servicios especiales como nariz, curva, senchamannual, etc.
- Visualización de archivos guardados.
- Conexión segura a Firebase para autenticación y persistencia de proyectos en Firestore; los planos SVG se descargan localmente sin Firebase Storage.
- Interfaz amigable desarrollada con React.
- **Optimización de corte de tableros**: La aplicación calcula automáticamente cuántos tableros de melamina son necesarios para una lista de piezas dadas, minimizando el desperdicio de material.
- **Historial de cambios**: Los diseñadores pueden ver los cambios realizados en cada despiece, con detalles sobre el usuario y la fecha.
- **Seguridad y protección de datos**: El sistema cuenta con niveles de seguridad robustos para proteger tanto los datos personales de los usuarios como los despieces creados.

---

## Tecnologías usadas

- **React** 19.1.0
- **Firebase** 11.6.0
- **React Router DOM** 7.5.1
- **React Icons**
- **Google reCAPTCHA**
- **Webpack & React Scripts**
- **NPM 11.3.0**

---

## Requisitos mínimos

Antes de instalar y correr el proyecto, asegúrate de contar con lo siguiente:

- **Node.js** versión 18.0.0 o superior
- **NPM** versión 9.0.0 o superior
- **Navegador** moderno actualizado (se recomienda Google Chrome o Microsoft Edge)
- **Conexión a Internet** para conectar con Firebase
- **Sistema operativo**: Windows 10/11, MacOS o una distribución Linux moderna
- **RAM recomendada**: mínimo 4GB (8GB ideal para desarrollo más fluido)

## Instalación

1. **Clona el repositorio**

```bash
git clone https://github.com/tu_usuario/adn.git
cd adn
```

2. **Instala las dependencias**

```bash
npm install
```
3. **Inicia el servidor de desarrollo**

```bash
npm start
```

Por defecto, la aplicación se ejecutará en el puerto 3000 y abrirá automáticamente en tu navegador en http://localhost:3000.

Si deseas cambiar el puerto en el que se ejecuta la aplicación, sigue estos pasos:

* **1** Abre el archivo .env en la raíz del proyecto (si no existe, créalo).

* **2** Agrega o modifica la siguiente línea para establecer el puerto que desees:

## Uso

### Nomenclaturas y servicios

ADN inicia sin servicios especiales configurados. En la pantalla del modelo de despiece, abrí **Nomenclaturas / Servicios** desde el menú para consultar y gestionar el catálogo.

Para importar un diccionario, elegí **Importar diccionario JSON** y seleccioná el archivo. ADN valida la estructura, muestra una vista previa y sólo reemplaza y guarda el catálogo global después de tu confirmación. Si el archivo no se puede leer o contiene errores, informa el problema y mantiene el catálogo actual sin cambios.

El catálogo global vigente se utiliza en vivo para el usuario. **Códigos generales** es una plantilla neutral opcional con el autoload desactivado: sólo se aplica mediante una importación confirmada. ADN no crea, conserva, documenta ni distribuye diccionarios asociados con empresas específicas.

### Planos de servicios

Un servicio importado puede declarar un `planProfile` neutral con su alcance, modo, geometrías permitidas y parámetros físicos. El motor sólo interpreta primitivas CAD genéricas; nunca activa comportamientos a partir del nombre comercial o visible del servicio. Cada usuario también puede crear plantillas privadas para círculos, esquinas redondeadas y chaflanes desde **Nomenclaturas / Servicios**, duplicarlas como variantes independientes y asociarlas a sus servicios sin escribir JSON.

En la grilla de despiece, hacé clic derecho sobre **Detalle** cuando la fila contenga un servicio detectado o represente más de una pieza. Desde el menú podés abrir el plano, definir el contorno real rectangular o en L, configurar cada servicio detectado, seleccionar las líneas que reciben un tratamiento de canto y separar unidades que necesiten configuraciones diferentes. El lienzo y la exportación muestran simultáneamente el contorno, todas las geometrías de servicio y todos los cantos seleccionados. Las piezas idénticas comparten inicialmente un solo plano.

Las cotas generales se dibujan por fuera de la pieza. Cada plano editable se persiste como JSON compacto embebido en `fila.servicePlan`: conserva la versión, unidades, contorno real, servicios, geometrías seleccionadas, parámetros, líneas de canto y los snapshots mínimos de la geometría autoral; no guarda el perfil completo del catálogo. Las filas y nomenclaturas legadas siguen siendo compatibles, y la geometría original elegida por el usuario se conserva al reabrir aunque una plantilla del catálogo cambie o se elimine. Si una línea guardada ya no existe en el contorno actual, ADN bloquea **Aplicar plano** y pide revisarla en lugar de descartarla silenciosamente.

Aplicar un plano cambia el proyecto en memoria. Usá **Guardar Despiece** para cruzar el límite público de guardado explícito en Firestore; las ediciones normales del proyecto también cuentan con autoguardado con debounce de 10 segundos. **Descargar SVG** serializa el plano combinado visible, crea un archivo `.svg` standalone desde un `Blob` y un `blob:` URL del navegador, y no realiza solicitudes a Firebase Storage ni a ningún exportador del servidor.

**Diseñador**: Los diseñadores pueden crear despieces, cargar archivos XML, y editar las piezas con detalles como material, medidas y servicios especiales.

**Vendedor**: Los vendedores pueden ver los despieces, pero no tienen acceso para cargar o editar archivos XML.

**Administrador**: Los administradores pueden gestionar usuarios, ver todos los archivos y despieces, y realizar configuraciones avanzadas de la aplicación.
