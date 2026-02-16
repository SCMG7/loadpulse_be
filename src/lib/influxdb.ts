import { InfluxDB, Point, WriteApi, QueryApi } from '@influxdata/influxdb-client';
import { config } from '../config/index.js';

class InfluxDBClient {
  private client: InfluxDB | null = null;
  private writeApi: WriteApi | null = null;
  private queryApi: QueryApi | null = null;
  private enabled: boolean;

  constructor() {
    this.enabled = config.influxEnabled;
    if (this.enabled) {
      this.client = new InfluxDB({ url: config.influxUrl, token: config.influxToken });
      this.writeApi = this.client.getWriteApi(config.influxOrg, config.influxBucket, 'ns');
      this.queryApi = this.client.getQueryApi(config.influxOrg);
      console.log('InfluxDB client initialized');
    } else {
      console.log('InfluxDB not configured - metrics storage disabled');
    }
  }

  writeMetric(measurement: string, tags: Record<string, string>, fields: Record<string, number | string | boolean>) {
    if (!this.enabled || !this.writeApi) return;
    const point = new Point(measurement);
    Object.entries(tags).forEach(([k, v]) => point.tag(k, v));
    Object.entries(fields).forEach(([k, v]) => {
      if (typeof v === 'number') point.floatField(k, v);
      else if (typeof v === 'boolean') point.booleanField(k, v);
      else point.stringField(k, v);
    });
    this.writeApi.writePoint(point);
  }

  async writeTestRunMetrics(testRunId: string, metrics: any) {
    if (!this.enabled) return;
    const tags = { testRunId, testId: metrics.testId, workspaceId: metrics.workspaceId };
    this.writeMetric('http_req_duration', tags, metrics.httpReqDuration);
    this.writeMetric('http_reqs', tags, metrics.httpReqs);
    this.writeMetric('http_req_failed', tags, metrics.httpReqFailed);
    this.writeMetric('vus', tags, metrics.vus);
    await this.flush();
  }

  async flush() {
    if (!this.enabled || !this.writeApi) return;
    await this.writeApi.flush();
  }

  async close() {
    if (!this.enabled || !this.writeApi) return;
    await this.writeApi.close();
  }
}

export const influxDB = new InfluxDBClient();
