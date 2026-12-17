FROM --platform=$BUILDPLATFORM golang:1.24-alpine AS builder
ARG TARGETARCH
WORKDIR /app
COPY go.mod go.sum *.go ./
ENV GOPROXY=https://goproxy.io,direct GONOSUMDB=*
RUN go mod tidy && CGO_ENABLED=0 GOOS=linux GOARCH=$TARGETARCH go build -o main .

FROM alpine:latest
RUN apk --no-cache add ca-certificates ffmpeg
WORKDIR /root
COPY --from=builder /app/main .
RUN mkdir -p /app/data/files /app/data/thumbnails
EXPOSE 8080
CMD ["./main"]
