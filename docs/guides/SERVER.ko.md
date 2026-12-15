# 서버 실행과 원격 접속

Node.js 24를 사용하고, 처음 한 번 프로젝트 루트에서 `npm ci`를 실행합니다.

## 빌드한 웹 앱과 API를 함께 실행

```sh
npm run build
npm run server
```

기본 주소는 `http://localhost:8787`입니다. 서버는 `127.0.0.1`에 바인딩하므로 이 컴퓨터에서만 접속할 수 있습니다. 종료는 실행 터미널에서 Ctrl+C입니다.

다른 컴퓨터에서 접속하게 하려면 실행 중인 서버를 종료한 뒤 다음 명령으로 실행합니다.

```sh
npm run server:remote
```

`0.0.0.0:8787`에서 요청을 받고, 접속할 때는 `http://<서버-IP>:8787`을 사용합니다. 예를 들어 서버 IP가 `192.168.1.10`이면 주소는 `http://192.168.1.10:8787`입니다.

포트나 바인딩 주소를 지정할 수도 있습니다.

```sh
npm run server:remote -- --port 9000
npm run server -- --host 192.168.1.10 --port 9000
npm run server -- --help
```

실행 인자는 환경변수 `HOST`, `PORT`보다 우선합니다. `--remote`는 `HOST` 대신 `0.0.0.0`을 사용하고, `--host`를 함께 지정하면 해당 주소가 우선합니다.

## 수정하면서 개발

두 터미널에서 각각 실행합니다.

```sh
# 터미널 1: API 서버
npm run server

# 터미널 2: 웹 개발 서버
npm run dev
```

브라우저 주소는 `http://localhost:5173`입니다. 웹 개발 서버가 `/api` 요청을 이 컴퓨터의 API 서버로 전달합니다.

API는 앱이 열린 origin의 요청만 받습니다. 같은 컴퓨터의 다른 포트에서 열린 페이지가 API 포트로 직접 보내는 요청은 거절됩니다. 개발 서버가 `/api`를 자기 origin 아래로 전달하므로 개발 화면에서는 직접 API 주소를 쓰지 않아도 됩니다.

다른 컴퓨터에서도 개발 화면을 확인하려면 터미널 2에서 `npm run dev:remote`를 실행하고 `http://<서버-IP>:5173`에 접속합니다. API 서버는 기본 localhost 모드로 두어도 됩니다.

## 리눅스 서버 배포본

압축을 푼 `aidc-studio` 폴더에서 실행합니다. 빌드와 npm 설치는 필요 없고 Node.js 24가 필요합니다.

```sh
sh start.sh                         # localhost만 허용
sh start.sh --remote                # 다른 컴퓨터 접속 허용
sh start.sh --remote --port 9000
```

`install.sh`로 설치했다면 `aidc-studio` 또는 `aidc-studio --remote`를 사용합니다.

## Docker Compose

```sh
docker compose up --build -d         # 호스트의 localhost에만 포트 공개
AIDC_BIND_HOST=0.0.0.0 docker compose up --build -d  # Linux 셸: 원격 접속 허용
docker compose down                 # 종료
```

컨테이너 내부의 서버는 `0.0.0.0`을 유지하며, 호스트에 공개하는 주소를 `AIDC_BIND_HOST`로 선택합니다.

## 인터넷에서 접속

remote 명령은 서버의 네트워크 접속을 허용합니다. 인터넷에서 접속하려면 공인 주소가 있는 서버 또는 공유기 포트 전달·방화벽·리버스 프록시 설정이 별도로 필요합니다. 이 명령만으로 공개 URL이나 HTTPS가 생성되지는 않습니다.

기존의 공유 암호 기능은 `AIDC_SHARED_SECRET` 환경변수로 설정할 수 있습니다. 여러 사람이 같은 서버에 접속하면 서버에 저장된 프로젝트를 함께 사용합니다.

다른 컴퓨터나 컨테이너 네트워크를 통해 AI 연결을 사용하려면 공유 암호를 설정하세요. 같은 서버에서 HTTPS 리버스 프록시를 운영한다면 프록시가 원래 `Host`와 `X-Forwarded-Proto: https`를 전달하도록 설정하세요.

### 리버스 프록시 뒤의 로컬 전용 기능

폴더 탐색, 저장소 설정, AI 설정, 네이티브 렌더링은 서버 컴퓨터의 브라우저에서만 열리도록 되어 있습니다. 같은 컴퓨터의 리버스 프록시가 전달하는 요청은 모두 `127.0.0.1`에서 옵니다. nginx의 기본 설정은 그대로 둡니다(`Host`를 업스트림 주소로, `X-Forwarded-*` 없음). 그러면 서버는 프록시 뒤의 모든 호출자를 서버 컴퓨터의 브라우저로 보고, 로컬 전용 기능이 네트워크에 열립니다. 요청만으로는 구별할 수 없으므로 프록시를 서버에 알리세요.

```sh
AIDC_TRUST_PROXY=loopback sh start.sh --remote          # 같은 컴퓨터의 프록시
AIDC_TRUST_PROXY=10.0.0.0/8,192.168.1.5 sh start.sh --remote   # 다른 컴퓨터의 프록시: 주소 또는 IPv4 대역
```

신뢰된 프록시가 전달한 요청의 클라이언트는 `X-Forwarded-For`(또는 `Forwarded`)의 **마지막** 주소로 정합니다 — 프록시가 덧붙인 실제 피어입니다. 프록시가 클라이언트를 밝히지 않은 요청은 다른 사람의 요청으로 봅니다. 로컬 전용 기능을 프록시를 통해 쓰려면 프록시가 `X-Forwarded-For`를 보내야 하며, 같은 컴퓨터의 프록시를 신뢰하면 포트에 직접 연결한 브라우저는 더 이상 로컬로 보지 않습니다.

```nginx
proxy_set_header Host $http_host;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
```
