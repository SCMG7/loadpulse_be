import { spawn } from 'child_process';
import { writeFile, unlink, mkdir } from 'fs/promises';
import { join } from 'path';
import { Test, ExecutorType } from '@prisma/client';
import { influxDB } from '../lib/influxdb.js';

interface ExecutionResult {
  success: boolean;
  duration: number;
  vuMinutes: number;
  metrics: any;
  thresholdsPassed: boolean;
  thresholdsResult: any[];
  logs: string;
}

class K6ExecutorService {
  private tempDir = '/tmp/loadpulse-k6';

  constructor() {
    mkdir(this.tempDir, { recursive: true }).catch(console.error);
  }

  generateK6Script(test: Test, testRunId: string): string {
    const executorConfig = test.executorConfig as any;
    const headers = test.headers as Record<string, string>;
    
    let executorOptions = '';
    switch (test.executorType) {
      case 'CONSTANT_VUS':
        executorOptions = `executor: 'constant-vus', vus: ${executorConfig.vus || 1}, duration: '${executorConfig.duration || '30s'}'`;
        break;
      case 'RAMPING_VUS':
        const stages = (executorConfig.stages || []).map((s: any) => `{ duration: '${s.duration}', target: ${s.target} }`).join(',');
        executorOptions = `executor: 'ramping-vus', startVUs: 0, stages: [${stages}]`;
        break;
      case 'CONSTANT_ARRIVAL_RATE':
        executorOptions = `executor: 'constant-arrival-rate', rate: ${executorConfig.rate || 1}, timeUnit: '${executorConfig.timeUnit || '1s'}', duration: '${executorConfig.duration || '30s'}', preAllocatedVUs: ${executorConfig.preAllocatedVUs || 1}, maxVUs: ${executorConfig.maxVUs || 10}`;
        break;
      case 'RAMPING_ARRIVAL_RATE':
        const rateStages = (executorConfig.stages || []).map((s: any) => `{ duration: '${s.duration}', target: ${s.target} }`).join(',');
        executorOptions = `executor: 'ramping-arrival-rate', startRate: 0, timeUnit: '${executorConfig.timeUnit || '1s'}', stages: [${rateStages}], preAllocatedVUs: ${executorConfig.preAllocatedVUs || 1}, maxVUs: ${executorConfig.maxVUs || 10}`;
        break;
      case 'PER_VU_ITERATIONS':
        executorOptions = `executor: 'per-vu-iterations', vus: ${executorConfig.vus || 1}, iterations: ${executorConfig.iterations || 1}, maxDuration: '${executorConfig.maxDuration || '10m'}'`;
        break;
      case 'SHARED_ITERATIONS':
        executorOptions = `executor: 'shared-iterations', vus: ${executorConfig.vus || 1}, iterations: ${executorConfig.iterations || 1}, maxDuration: '${executorConfig.maxDuration || '10m'}'`;
        break;
      default:
        executorOptions = `executor: 'constant-vus', vus: 1, duration: '30s'`;
    }

    const headersStr = Object.entries(headers).map(([k, v]) => `'${k}': '${v}'`).join(',\n        ');
    const bodyStr = test.body ? `JSON.stringify(${test.body})` : 'null';

    return `
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const errorRate = new Rate('error_rate');
const requestDuration = new Trend('request_duration');

export const options = {
  scenarios: { default: { ${executorOptions}, gracefulStop: '30s' } },
  tags: { testRunId: '${testRunId}', testId: '${test.id}' },
};

export default function() {
  const params = { headers: { ${headersStr} } };
  const startTime = new Date().getTime();
  
  const response = ${['GET', 'HEAD', 'OPTIONS'].includes(test.method) 
    ? `http.${test.method.toLowerCase()}('${test.targetUrl}', params)`
    : `http.${test.method.toLowerCase()}('${test.targetUrl}', ${bodyStr}, params)`};
  
  requestDuration.add(new Date().getTime() - startTime);
  const success = check(response, { 'status is 2xx': (r) => r.status >= 200 && r.status < 300 });
  errorRate.add(!success);
  sleep(0.1);
}

export function handleSummary(data) {
  return { 'stdout': JSON.stringify(data, null, 2) };
}`;
  }

  async executeTest(test: Test, testRunId: string): Promise<ExecutionResult> {
    const startTime = Date.now();
    const script = this.generateK6Script(test, testRunId);
    const scriptPath = join(this.tempDir, `${testRunId}.js`);
    await writeFile(scriptPath, script, 'utf-8');

    return new Promise((resolve, reject) => {
      let stdout = '', stderr = '';
      const k6Process = spawn('k6', ['run', scriptPath]);

      k6Process.stdout.on('data', (data) => { stdout += data.toString(); });
      k6Process.stderr.on('data', (data) => { stderr += data.toString(); });

      k6Process.on('close', async (code) => {
        const duration = Math.round((Date.now() - startTime) / 1000);
        unlink(scriptPath).catch(() => {});

        try {
          const metrics = this.parseK6Output(stdout);
          const executorConfig = test.executorConfig as any;
          const vuMinutes = this.calculateVUMinutes(test.executorType, executorConfig, duration);

          // Write metrics to InfluxDB for Grafana visualization
          try {
            await this.writeMetricsToInfluxDB(testRunId, test.id, test.workspaceId, metrics);
          } catch (influxError) {
            console.error('Failed to write to InfluxDB:', influxError);
            // Don't fail the test if InfluxDB write fails
          }

          resolve({
            success: code === 0,
            duration,
            vuMinutes,
            metrics,
            thresholdsPassed: true,
            thresholdsResult: [],
            logs: stdout + '\n' + stderr,
          });
        } catch (error: any) {
          console.error('Parse error:', error);
          resolve({
            success: false,
            duration,
            vuMinutes: 0,
            metrics: this.getEmptyMetrics(),
            thresholdsPassed: false,
            thresholdsResult: [],
            logs: stdout + '\n' + stderr + '\nParse error: ' + error.message,
          });
        }
      });

      k6Process.on('error', (error) => reject(new Error(`Failed to spawn k6: ${error.message}`)));
      setTimeout(() => { k6Process.kill('SIGTERM'); reject(new Error('Timeout')); }, 3600000);
    });
  }

  private parseK6Output(stdout: string): any {
    const metrics = this.getEmptyMetrics();

    try {
      // Find JSON block in output - look for the handleSummary output
      // Match the entire JSON object that contains "metrics"
      const jsonMatch = stdout.match(/\{[\s\S]*"metrics"\s*:\s*\{[\s\S]*\}[\s\S]*\}/);
      
      if (jsonMatch) {
        const summary = JSON.parse(jsonMatch[0]);
        
        if (summary.metrics) {
          const m = summary.metrics;
          
          // HTTP request duration - k6 stores values under .values
          if (m.http_req_duration?.values) {
            const d = m.http_req_duration.values;
            metrics.httpReqDuration = {
              avg: d.avg || 0,
              min: d.min || 0,
              max: d.max || 0,
              med: d.med || 0,
              p90: d['p(90)'] || 0,
              p95: d['p(95)'] || 0,
              p99: d['p(99)'] || 0,
            };
          }
          
          // HTTP requests count - under .values.count
          if (m.http_reqs?.values) {
            metrics.httpReqs = { 
              total: m.http_reqs.values.count || 0, 
              rate: m.http_reqs.values.rate || 0 
            };
            metrics.totalRequests = m.http_reqs.values.count || 0;
          }
          
          // HTTP failures - .values.passes = failed requests in k6
          if (m.http_req_failed?.values) {
            // http_req_failed rate=1 means 100% failed, rate=0 means 0% failed
            // passes = number of requests that matched (failed)
            // fails = number of requests that didn't match (succeeded)
            const failRate = m.http_req_failed.values.rate || 0;
            metrics.failedRequests = Math.round(metrics.totalRequests * failRate);
            metrics.httpReqFailed = {
              count: metrics.failedRequests,
              rate: failRate,
            };
          }
          
          // Successful requests = total - failed
          metrics.successfulRequests = metrics.totalRequests - metrics.failedRequests;
          
          // VUs - under .values
          if (m.vus?.values) {
            metrics.vus = { 
              value: m.vus.values.value || 0, 
              max: m.vus.values.max || 0 
            };
          }
          if (m.vus_max?.values) {
            metrics.vus.max = m.vus_max.values.max || m.vus_max.values.value || metrics.vus.max;
          }
          
          // Data transfer - under .values.count
          if (m.data_received?.values) {
            metrics.dataReceived = m.data_received.values.count || 0;
          }
          if (m.data_sent?.values) {
            metrics.dataSent = m.data_sent.values.count || 0;
          }
          
          // Iterations - under .values
          if (m.iterations?.values) {
            metrics.iterations = m.iterations.values.count || 0;
            metrics.iterationsRate = m.iterations.values.rate || 0;
          }
          
          // Iteration duration - under .values
          if (m.iteration_duration?.values) {
            const id = m.iteration_duration.values;
            metrics.iterationDuration = {
              avg: id.avg || 0,
              min: id.min || 0,
              max: id.max || 0,
              med: id.med || 0,
              p90: id['p(90)'] || 0,
              p95: id['p(95)'] || 0,
            };
          }

          // Checks - under .values
          if (m.checks?.values) {
            metrics.checks = { 
              passes: m.checks.values.passes || 0, 
              fails: m.checks.values.fails || 0 
            };
          }

          console.log('Parsed metrics:', JSON.stringify({
            totalRequests: metrics.totalRequests,
            successfulRequests: metrics.successfulRequests,
            failedRequests: metrics.failedRequests,
            avgLatency: metrics.httpReqDuration.avg,
          }));
        }
      } else {
        console.log('No JSON found in k6 output');
      }
    } catch (error) {
      console.error('Failed to parse k6 output:', error);
    }
    
    return metrics;
  }

  private getEmptyMetrics() {
    return {
      totalRequests: 0, 
      successfulRequests: 0, 
      failedRequests: 0,
      httpReqDuration: { avg: 0, min: 0, max: 0, med: 0, p90: 0, p95: 0, p99: 0 },
      httpReqs: { total: 0, rate: 0 },
      httpReqFailed: { count: 0, rate: 0 },
      vus: { value: 0, max: 0 },
      dataReceived: 0, 
      dataSent: 0, 
      iterations: 0,
      iterationsRate: 0,
      iterationDuration: { avg: 0, min: 0, max: 0, med: 0, p90: 0, p95: 0 },
      checks: { passes: 0, fails: 0 },
    };
  }

  private calculateVUMinutes(executorType: ExecutorType, config: any, durationSeconds: number): number {
    const durationMinutes = durationSeconds / 60;
    switch (executorType) {
      case 'CONSTANT_VUS': 
        return (config.vus || 1) * durationMinutes;
      case 'RAMPING_VUS': {
        const stages = config.stages || [];
        if (stages.length === 0) return durationMinutes;
        let totalVUSeconds = 0;
        let prevTarget = config.startVUs || 0;
        for (const stage of stages) {
          const stageDuration = this.parseDuration(stage.duration);
          const avgVUs = (prevTarget + stage.target) / 2;
          totalVUSeconds += avgVUs * stageDuration;
          prevTarget = stage.target;
        }
        return totalVUSeconds / 60;
      }
      case 'CONSTANT_ARRIVAL_RATE': 
        return (config.preAllocatedVUs || 1) * durationMinutes;
      case 'RAMPING_ARRIVAL_RATE':
        return (config.preAllocatedVUs || 1) * durationMinutes;
      default: 
        return durationMinutes;
    }
  }

  private parseDuration(duration: string): number {
    const match = duration.match(/^(\d+)(s|m|h)$/);
    if (!match) return 0;
    const value = parseInt(match[1], 10);
    const unit = match[2];
    if (unit === 's') return value;
    if (unit === 'm') return value * 60;
    if (unit === 'h') return value * 3600;
    return 0;
  }

  private async writeMetricsToInfluxDB(testRunId: string, testId: string, workspaceId: string, metrics: any): Promise<void> {
    const tags = { testRunId, testId, workspaceId };

    // Write HTTP request duration metrics
    influxDB.writeMetric('http_req_duration', tags, {
      avg: metrics.httpReqDuration.avg,
      min: metrics.httpReqDuration.min,
      max: metrics.httpReqDuration.max,
      med: metrics.httpReqDuration.med,
      p90: metrics.httpReqDuration.p90,
      p95: metrics.httpReqDuration.p95,
      p99: metrics.httpReqDuration.p99,
    });

    // Write HTTP requests metrics
    influxDB.writeMetric('http_reqs', tags, {
      total: metrics.httpReqs.total,
      rate: metrics.httpReqs.rate,
      successful: metrics.successfulRequests,
      failed: metrics.failedRequests,
    });

    // Write error rate
    influxDB.writeMetric('http_req_failed', tags, {
      count: metrics.failedRequests,
      rate: metrics.httpReqFailed.rate,
    });

    // Write VU metrics
    influxDB.writeMetric('vus', tags, {
      value: metrics.vus.value,
      max: metrics.vus.max,
    });

    // Write data transfer metrics
    influxDB.writeMetric('data_transfer', tags, {
      received: metrics.dataReceived,
      sent: metrics.dataSent,
    });

    // Write iteration metrics
    influxDB.writeMetric('iterations', tags, {
      count: metrics.iterations,
      rate: metrics.iterationsRate,
      duration_avg: metrics.iterationDuration.avg,
    });

    // Flush to ensure data is written
    await influxDB.flush();
    console.log(`Metrics written to InfluxDB for run ${testRunId}`);
  }
}

export const k6Executor = new K6ExecutorService();
