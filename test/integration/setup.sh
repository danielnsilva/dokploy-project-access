set -e
version="$1"
ip=$(ip -4 route get 1.1.1.1 | awk '{for (i = 1; i < NF; i++) if ($i == "src") print $(i + 1)}')
docker swarm init --advertise-addr "$ip" >/dev/null
docker network create --driver overlay --attachable dokploy-network >/dev/null
mkdir -p /etc/dokploy
chmod 755 /etc/dokploy
head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n' | docker secret create dokploy_postgres_password - >/dev/null
head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n' | docker secret create dokploy_auth_secret - >/dev/null
docker service create -d -q --name dokploy-postgres --network dokploy-network \
  -e POSTGRES_USER=dokploy -e POSTGRES_DB=dokploy \
  --secret source=dokploy_postgres_password,target=/run/secrets/postgres_password \
  -e POSTGRES_PASSWORD_FILE=/run/secrets/postgres_password \
  --mount type=volume,source=dokploy-postgres,target=/var/lib/postgresql/data \
  postgres:16
docker service create -d -q --name dokploy-redis --network dokploy-network \
  --mount type=volume,source=dokploy-redis,target=/data \
  redis:7
docker service create -d -q --name dokploy --network dokploy-network \
  --mount type=bind,source=/var/run/docker.sock,target=/var/run/docker.sock \
  --mount type=bind,source=/etc/dokploy,target=/etc/dokploy \
  --mount type=volume,source=dokploy,target=/root/.docker \
  --secret source=dokploy_postgres_password,target=/run/secrets/postgres_password \
  --secret source=dokploy_auth_secret,target=/run/secrets/dokploy_auth_secret \
  --publish published=3000,target=3000,mode=host \
  -e RELEASE_TAG=latest \
  -e POSTGRES_PASSWORD_FILE=/run/secrets/postgres_password \
  -e BETTER_AUTH_SECRET_FILE=/run/secrets/dokploy_auth_secret \
  "dokploy/dokploy:$version"
