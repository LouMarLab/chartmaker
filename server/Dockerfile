# syntax=docker/dockerfile:1
# Multi-stage image: builds the web app (pnpm workspace) and the API, serves both from one container.
# Build from the REPOSITORY ROOT:   docker build -f server/Dockerfile -t chartmaker .
# Run (SQL Server):                 docker run -p 8080:8080 \
#     -e Database__Provider=SqlServer -e ConnectionStrings__Chartmaker="Server=…;Database=Chartmaker;…" \
#     -e Auth__Scheme=JwtBearer -e Auth__JwtBearer__Authority=… -e Auth__JwtBearer__Audience=… chartmaker
# Apply migrations separately (see docs/BACKEND.md); the container does not migrate in Production.

ARG NODE_VERSION=22.12.0
ARG DOTNET_VERSION=10.0

# ---- 1. web app -------------------------------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS web
WORKDIR /src
RUN corepack enable
# Copy only what the build needs – never `COPY . .`: the repo may contain sample-data/ (company data).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages packages
COPY apps apps
RUN pnpm install --frozen-lockfile \
    && pnpm --filter "./apps/web" build \
    && mkdir -p packages/contracts/schemas

# ---- 2. API -------------------------------------------------------------------------------------------------------
FROM mcr.microsoft.com/dotnet/sdk:${DOTNET_VERSION} AS api
WORKDIR /src
COPY server/ server/
COPY --from=web /src/packages/contracts/schemas packages/contracts/schemas
RUN dotnet publish server/src/Chartmaker.Api/Chartmaker.Api.csproj -c Release -o /out /p:UseAppHost=false

# ---- 3. runtime ---------------------------------------------------------------------------------------------------
FROM mcr.microsoft.com/dotnet/aspnet:${DOTNET_VERSION} AS runtime
WORKDIR /app
COPY --from=api /out ./
COPY --from=web /src/apps/web/dist ./spa
ENV ASPNETCORE_HTTP_PORTS=8080 \
    Spa__Path=/app/spa \
    DOTNET_CLI_TELEMETRY_OPTOUT=1
EXPOSE 8080
USER $APP_UID
# Liveness/readiness probe: GET /health (anonymous; includes a database check).
ENTRYPOINT ["dotnet", "Chartmaker.Api.dll"]
